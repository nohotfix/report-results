// ncc entry for the deployment action (`deployment/action.yml` → `dist/deployment/index.js`).
// The logic lives in deployment.ts so it can be unit-tested without auto-running.
import { runDeployment } from "./deployment.js";

void runDeployment();
