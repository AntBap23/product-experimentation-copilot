declare namespace Cloudflare {
  interface Env {
    WORKFLOW_OPERATIONS?: DurableObjectNamespace<import("./worker/workflows").WorkflowOperations>;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
