package io.vertebra.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

/**
 * Paginated list response wrapper.
 *
 * @param <T> the type of items in the list
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class PaginatedList<T> {

    @JsonProperty("data")
    private List<T> data;

    @JsonProperty("total")
    private int total;

    @JsonProperty("limit")
    private int limit;

    @JsonProperty("offset")
    private int offset;

    public PaginatedList() {}

    public List<T> getData() { return data; }
    public void setData(List<T> data) { this.data = data; }

    public int getTotal() { return total; }
    public void setTotal(int total) { this.total = total; }

    public int getLimit() { return limit; }
    public void setLimit(int limit) { this.limit = limit; }

    public int getOffset() { return offset; }
    public void setOffset(int offset) { this.offset = offset; }
}
