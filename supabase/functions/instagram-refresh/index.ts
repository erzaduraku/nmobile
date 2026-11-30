// Entry point. The request handler lives in handler.ts so tests can call it directly.
import { handler } from './handler.ts'

Deno.serve(handler)
