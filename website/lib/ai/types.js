// Provider-neutral AI types shared by the runtime, the router and every provider adapter.
export class AiProviderError extends Error {
    retryable;
    status;
    constructor(message, retryable, status) {
        super(message);
        this.retryable = retryable;
        this.status = status;
    }
}
/** Raised by the router for configuration problems (unknown model, missing key...). */
export class AiConfigError extends Error {
}