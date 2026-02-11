# @axinom/mcp-framework

A generic, enterprise-grade MCP (Model Context Protocol) server framework with built-in support for authentication, tracing, audit logging, rate limiting, and more.

## Features

- **Authentication Middleware** - Static API key validation with configurable headers
- **Tracing Middleware** - Correlation IDs for request tracking
- **Audit Middleware** - Comprehensive logging of all tool invocations
- **Rate Limiting** - Per-key rate limiting with sliding window
- **Validation** - Zod schema validation for tool inputs
- **Error Handling** - Normalized error responses with correlation IDs
- **Health Checks** - Aggregated health status for monitoring
- **Storage Adapters** - Redis and in-memory storage options

## Installation

```bash
pnpm add @axinom/mcp-framework
```

## Quick Start

```typescript
import {
  McpFramework,
  AuthMiddleware,
  TracingMiddleware,
  AuditMiddleware,
  RateLimitMiddleware,
  RedisAdapter,
  PinoLogger,
  ToolBuilder
} from '@axinom/mcp-framework';
import { z } from 'zod';

// Create framework instance
const framework = new McpFramework({
  name: 'my-mcp-service',
  version: '1.0.0',
  transport: 'http',
  port: 3000,
});

// Configure logging
const logger = new PinoLogger({
  level: 'info',
  serviceName: 'my-service',
  prettyPrint: process.env.NODE_ENV !== 'production'
});
framework.useLogger(logger);

// Configure storage (optional)
const storage = new RedisAdapter({ host: 'localhost', port: 6379 });
framework.useStorage(storage);

// Add middleware
framework.use(new TracingMiddleware());
framework.use(new AuthMiddleware({ keys: ['my-api-key'] }));
framework.use(new RateLimitMiddleware({ maxRequests: 100 }));
framework.use(new AuditMiddleware({ storage }));

// Register tools
framework.registerTool(
  new ToolBuilder('hello')
    .description('Say hello')
    .input(z.object({ name: z.string() }))
    .handler(async (input, ctx) => {
      return {
        content: [{ type: 'text', text: `Hello, ${input.name}!` }]
      };
    })
    .build()
);

// Start server
await framework.start();
```

## Middleware

Middleware executes in the order registered. Recommended order:

1. `ErrorHandlerMiddleware` - Catches all errors
2. `TracingMiddleware` - Adds correlation IDs
3. `AuthMiddleware` - Validates API keys
4. `RateLimitMiddleware` - Enforces rate limits
5. `AuditMiddleware` - Logs all requests

## API

### McpFramework

Main framework class that wraps the MCP SDK.

```typescript
const framework = new McpFramework({
  name: string,
  version: string,
  transport: 'http' | 'stdio',
  port?: number,
  host?: string,
});

framework.useLogger(logger: Logger);
framework.useStorage(storage: StorageAdapter);
framework.use(middleware: Middleware);
framework.registerTool(tool: ToolDefinition);
await framework.start();
await framework.stop();
```

### ToolBuilder

Fluent API for building tool definitions.

```typescript
new ToolBuilder('tool_name')
  .description('Tool description')
  .input(zodSchema)
  .output(zodSchema) // optional
  .handler(async (input, ctx) => response)
  .build()
```

### Storage Adapters

```typescript
// Redis (production)
const redis = new RedisAdapter({
  host: 'localhost',
  port: 6379,
  password?: string,
  db?: number,
  keyPrefix?: string,
});

// Memory (testing)
const memory = new MemoryAdapter();
```

## License

MIT
