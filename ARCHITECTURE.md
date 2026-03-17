# Architecture and Scaling

## 1. How would you scale this to 100k users?

- Use managed MongoDB (Atlas) with replica set, sharding on `userId` to distribute load.
- Put API behind load balancer (Azure App Service, AWS ALB, or Kubernetes with HPA).
- Use stateless API instances and move session/token management to JWT to avoid affinity.
- Move analysis work to queued workers (e.g., RabbitMQ / Azure Service Bus), so user request is non-blocking for LLM calls.
- Add autoscaling based on CPU, memory and queue length, plus caching layer (Redis) to reduce repeated DB read.

## 2. How would you reduce LLM cost?

- Use local/free LLMs when possible (e.g., local Llama family via `llama.cpp` / OpenAI embeddings with lower-cost model).
- Batch analysis requests and process in worker jobs; avoid making LLM calls for every read.
- Cache results for each journal or text hash; if text doesn’t change, reuse analysis.
- Use heuristic fallback (as included) for low-importance paths and only call external LLM in high-value cases.
- Limit prompt size and max tokens precisely; tune brevity.

## 3. How would you cache repeated analysis?

- Persist analysis on journal creation (`emotion`, `keywords`, `summary` fields).
- Add `analysisHash` and TTL caches in Redis for duplicate text input.
- On analyze endpoint, compute `hash(text)`; if exists in Redis/DB, return existing output.
- Use edge caching for query endpoints where user-specific insights are relatively static (e.g., with stale-while-revalidate).

## 4. How would you protect sensitive journal data?

- Encrypt PII data at rest with database encryption.
- Enable TLS for all transport (`HTTPS`) and enforce strict CORS.
- Use JWT with good secrets; ensure `userId` is not modifiable by unauthorized clients (verify user session/user ownership in APIs).
- Apply field-level encryption for sensitive text in database and decrypt on API output.
- Implement access control and audit logging; optionally run DLP scanning.

## Notes

- Backend supports both built-in auth and open endpoints. For production, tighten auth on `/api/journal*` with JWT.
- The application is containerizable and supports Docker deployment quickly.
