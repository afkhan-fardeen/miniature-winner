/**
 * SSRF-guarded outbound HTTP. The only module allowed to fetch monitored hosts.
 */
export { safeFetch, isTestLoopbackAllowed } from './safe-fetch';
export { nodeTransport, MAX_DECOMPRESSION_RATIO } from './transport';
export { systemResolver } from './dns';
export { dohResolveTxt, parseTxtData, DOH_ENDPOINTS, type DohFetch } from './doh';
export { createMemoryLimiter } from './limiter';
export { classifyResponse, parseRetryAfter } from './detect';
export { USER_AGENT, SHOPIFY_CDN_HOSTS } from './types';
export type * from './types';
