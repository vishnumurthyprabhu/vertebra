//! Convenience macros for defining Vertebra API endpoints and triggers.
//!
//! These are `macro_rules!` macros that reduce boilerplate when building
//! applications on top of the Vertebra SDK.

/// Define a set of API endpoint handler functions.
///
/// Each entry specifies:
/// - A function name
/// - The HTTP method (GET, POST, PATCH, DELETE)
/// - The path pattern (using `{}` for path parameters)
/// - An optional request body type
/// - The response body type
///
/// The macro generates async functions that accept a [`VertebraClient`](crate::VertebraClient)
/// reference and the appropriate parameters, returning `Result<ResponseType, VertebraError>`.
///
/// # Example
///
/// ```rust,ignore
/// use vertebra_rs::{define_api, VertebraClient};
/// use serde::{Serialize, Deserialize};
///
/// #[derive(Debug, Serialize)]
/// struct MyRequest { pub name: String }
///
/// #[derive(Debug, Deserialize)]
/// struct MyResponse { pub id: String }
///
/// define_api! {
///     /// Create a thing.
///     fn create_thing(POST "/things") -> MyRequest => MyResponse;
///     /// List things.
///     fn list_things(GET "/things") => Vec<MyResponse>;
/// }
/// ```
#[macro_export]
macro_rules! define_api {
    // Entry with request body: fn name(METHOD "path") -> ReqType => RespType;
    (
        $(
            $(#[$meta:meta])*
            fn $name:ident ( $method:ident $path:literal ) -> $req:ty => $resp:ty ;
        )*
    ) => {
        $(
            $(#[$meta])*
            pub async fn $name(
                client: &$crate::VertebraClient,
                body: &$req,
            ) -> Result<$resp, $crate::VertebraError> {
                let url = format!("{}{}", client.base_url(), $path);
                let request = client.http_client()
                    .$method(&url)
                    .json(body);
                let request = $crate::__apply_auth(request, client.api_key());
                let response = request.send().await?;
                $crate::__handle_response(response).await
            }
        )*
    };

    // Entry without request body: fn name(METHOD "path") => RespType;
    (
        $(
            $(#[$meta:meta])*
            fn $name:ident ( $method:ident $path:literal ) => $resp:ty ;
        )*
    ) => {
        $(
            $(#[$meta])*
            pub async fn $name(
                client: &$crate::VertebraClient,
            ) -> Result<$resp, $crate::VertebraError> {
                let url = format!("{}{}", client.base_url(), $path);
                let request = client.http_client()
                    .$method(&url);
                let request = $crate::__apply_auth(request, client.api_key());
                let response = request.send().await?;
                $crate::__handle_response(response).await
            }
        )*
    };
}

/// Define trigger handler registrations for workflow execution.
///
/// Each entry specifies:
/// - A trigger name
/// - The trigger data type
/// - An async handler closure/function
///
/// This macro generates a function that returns a `Vec` of `TriggerDefinition`
/// structs, which can be registered with the Vertebra runtime.
///
/// # Example
///
/// ```rust,ignore
/// use vertebra_rs::define_trigger;
/// use serde::{Serialize, Deserialize};
///
/// #[derive(Debug, Clone, Serialize, Deserialize)]
/// struct WebhookData {
///     pub url: String,
///     pub payload: serde_json::Value,
/// }
///
/// #[derive(Debug, Clone, Serialize, Deserialize)]
/// struct ScheduleData {
///     pub cron: String,
/// }
///
/// define_trigger! {
///     "webhook" => WebhookData,
///     "schedule" => ScheduleData,
/// }
/// ```
#[macro_export]
macro_rules! define_trigger {
    (
        $(
            $trigger_name:literal => $data_type:ty
        ),* $(,)?
    ) => {
        /// A trigger definition pairing a name with its data type name.
        #[derive(Debug, Clone)]
        pub struct TriggerDefinition {
            /// The trigger identifier (e.g. "webhook", "schedule").
            pub name: &'static str,
            /// The Rust type name for the trigger data payload.
            pub data_type_name: &'static str,
        }

        /// Returns all trigger definitions declared via `define_trigger!`.
        pub fn registered_triggers() -> Vec<TriggerDefinition> {
            vec![
                $(
                    TriggerDefinition {
                        name: $trigger_name,
                        data_type_name: stringify!($data_type),
                    },
                )*
            ]
        }
    };
}

/// Internal helper: apply Bearer auth header if an API key is present.
///
/// This is used by the `define_api!` macro and is not part of the public API.
#[doc(hidden)]
pub fn __apply_auth(
    builder: reqwest::RequestBuilder,
    api_key: Option<&str>,
) -> reqwest::RequestBuilder {
    match api_key {
        Some(key) => builder.header("Authorization", format!("Bearer {key}")),
        None => builder,
    }
}

/// Internal helper: process an HTTP response, returning either the deserialized
/// body or a [`VertebraError`](crate::VertebraError).
///
/// This is used by the `define_api!` macro and is not part of the public API.
#[doc(hidden)]
pub async fn __handle_response<T: serde::de::DeserializeOwned>(
    response: reqwest::Response,
) -> Result<T, crate::VertebraError> {
    let status = response.status().as_u16();
    if response.status().is_success() {
        let body = response.json::<T>().await?;
        Ok(body)
    } else {
        let body_text = response.text().await.unwrap_or_default();
        if let Ok(err_body) = serde_json::from_str::<crate::error::ErrorResponseBody>(&body_text) {
            return Err(crate::VertebraError::from_api_response(status, err_body));
        }
        if let Ok(err_body) = serde_json::from_str::<crate::error::SimpleErrorBody>(&body_text) {
            return Err(crate::VertebraError::from_simple_error(status, err_body));
        }
        Err(crate::VertebraError::UnexpectedResponse {
            status_code: status,
            body: body_text,
        })
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn define_trigger_macro_produces_definitions() {
        define_trigger! {
            "webhook" => String,
            "schedule" => u64,
        }

        let triggers = registered_triggers();
        assert_eq!(triggers.len(), 2);
        assert_eq!(triggers[0].name, "webhook");
        assert_eq!(triggers[0].data_type_name, "String");
        assert_eq!(triggers[1].name, "schedule");
        assert_eq!(triggers[1].data_type_name, "u64");
    }
}
