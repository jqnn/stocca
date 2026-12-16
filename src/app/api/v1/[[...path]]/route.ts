import { handleRestRequest } from "~/server/rest";

/** REST API, see docs/API.md. */
export const dynamic = "force-dynamic";

export const GET = (request: Request) => handleRestRequest(request);
export const POST = (request: Request) => handleRestRequest(request);
export const PUT = (request: Request) => handleRestRequest(request);
export const PATCH = (request: Request) => handleRestRequest(request);
export const DELETE = (request: Request) => handleRestRequest(request);
