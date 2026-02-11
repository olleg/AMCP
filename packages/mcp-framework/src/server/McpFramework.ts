import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer, type Server as HttpServer } from 'node:http';
import type {
  FrameworkConfig,
  Logger,
  StorageAdapter,
  Middleware,
  ToolDefinition,
  RequestContext,
  ToolResponse,
  HealthStatus,
} from '../types.js';
import { MiddlewareStack } from '../middleware/MiddlewareStack.js';
import { HealthService, StorageHealthChecker } from '../health/HealthService.js';
import { ConsoleLogger } from '../logging/PinoLogger.js';
import { createValidationMiddleware } from '../middleware/ValidationMiddleware.js';
import { zodToJsonSchema } from '../utils/zodToJsonSchema.js';

/**
 * Main MCP Framework class - wraps MCP SDK with middleware support
 */
export class McpFramework {
  private config: FrameworkConfig;
  private mcpServer: McpServer;
  private httpServer?: HttpServer;
  private transport?: StreamableHTTPServerTransport | StdioServerTransport;
  private middlewareStack: MiddlewareStack;
  private healthService: HealthService;
  private tools: Map<string, ToolDefinition> = new Map();

  private _logger: Logger;
  private _storage?: StorageAdapter;

  constructor(config: FrameworkConfig) {
    this.config = config;
    this._logger = new ConsoleLogger({ service: config.name });

    this.mcpServer = new McpServer({
      name: config.name,
      version: config.version,
    });

    this.middlewareStack = new MiddlewareStack();
    this.healthService = new HealthService(config.version);
  }

  /**
   * Set the logger instance
   */
  useLogger(logger: Logger): this {
    this._logger = logger;
    return this;
  }

  /**
   * Get the logger instance
   */
  get logger(): Logger {
    return this._logger;
  }

  /**
   * Set the storage adapter
   */
  useStorage(storage: StorageAdapter): this {
    this._storage = storage;
    this.healthService.addChecker(new StorageHealthChecker(storage));
    return this;
  }

  /**
   * Get the storage adapter
   */
  get storage(): StorageAdapter | undefined {
    return this._storage;
  }

  /**
   * Add middleware to the stack
   */
  use(middleware: Middleware): this {
    this.middlewareStack.use(middleware);
    return this;
  }

  /**
   * Register an MCP tool
   */
  registerTool<TInput, TOutput>(tool: ToolDefinition<TInput, TOutput>): this {
    this.tools.set(tool.name, tool as ToolDefinition);

    // Get the Zod shape for MCP SDK (it expects Zod schemas, not JSON Schema)
    // The MCP SDK will convert Zod to JSON Schema internally
    const zodShape = this.extractZodShape(tool.inputSchema);

    // Register tool with MCP server using Zod shape directly
    this.mcpServer.tool(
      tool.name,
      tool.description,
      zodShape,
      async (params: Record<string, unknown>) => {
        return this.handleToolCall(tool.name, params);
      }
    );

    this._logger.info(`Registered tool: ${tool.name}`);
    return this;
  }

  /**
   * Extract Zod shape from a ZodObject schema
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private extractZodShape(schema: any): Record<string, any> {
    // If it's a ZodObject, extract the shape
    if (schema._def?.typeName === 'ZodObject') {
      return schema._def.shape();
    }
    // Otherwise return the schema as-is (might be already a shape)
    return schema;
  }

  /**
   * Handle a tool call through middleware stack
   */
  private async handleToolCall(
    toolName: string,
    params: unknown
  ): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
    const tool = this.tools.get(toolName);
    if (!tool) {
      throw new Error(`Tool not found: ${toolName}`);
    }

    // Create request context
    const ctx: RequestContext = {
      method: 'tools/call',
      toolName,
      params,
      headers: {}, // Will be populated by transport layer in production
      logger: this._logger.child({ tool: toolName }),
      storage: this._storage,
      responseHeaders: {},
    };

    // Create validation middleware for this tool's schema
    const validationMiddleware = createValidationMiddleware(tool.inputSchema);

    // Execute middleware stack with validation + tool handler
    const result = await this.middlewareStack.execute(ctx, async () => {
      // First validate
      await validationMiddleware.execute(ctx, async () => {
        return { content: [] }; // Dummy response for validation pass
      });

      // Then execute handler
      return tool.handler(ctx.params as never, ctx);
    });

    // Convert response to MCP format
    return {
      content: result.content.map((c) => ({
        type: 'text' as const,
        text: c.text || (c.resource ? JSON.stringify(c.resource) : ''),
      })),
    };
  }

  /**
   * Get health status
   */
  async getHealth(): Promise<HealthStatus> {
    return this.healthService.getHealth();
  }

  /**
   * Start the server
   */
  async start(): Promise<void> {
    if (this.config.transport === 'stdio') {
      await this.startStdio();
    } else {
      await this.startHttp();
    }
  }

  /**
   * Start stdio transport
   */
  private async startStdio(): Promise<void> {
    this.transport = new StdioServerTransport();
    await this.mcpServer.connect(this.transport);
    this._logger.info(`${this.config.name} started with stdio transport`);
  }

  /**
   * Start HTTP transport
   */
  private async startHttp(): Promise<void> {
    const port = this.config.port || 3000;
    const host = this.config.host || '0.0.0.0';

    this.httpServer = createServer(async (req, res) => {
      // Health check endpoint
      if (req.url === '/health' && req.method === 'GET') {
        const health = await this.getHealth();
        res.writeHead(health.status === 'healthy' ? 200 : 503, {
          'Content-Type': 'application/json',
        });
        res.end(JSON.stringify(health, null, 2));
        return;
      }

      // MCP endpoint
      if (req.url === '/mcp' || req.url === '/') {
        // Extract headers for context
        const headers: Record<string, string | undefined> = {};
        for (const [key, value] of Object.entries(req.headers)) {
          headers[key.toLowerCase()] = Array.isArray(value) ? value[0] : value;
        }

        // Create transport for this request
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => `session-${Date.now()}`,
        });

        // Handle the request
        await transport.handleRequest(req, res, req.headers);
        return;
      }

      // 404 for unknown routes
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
    });

    // Create a persistent transport for MCP
    this.transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => `session-${Date.now()}`,
    });

    await this.mcpServer.connect(this.transport);

    return new Promise((resolve) => {
      this.httpServer!.listen(port, host, () => {
        this._logger.info(`${this.config.name} started on http://${host}:${port}`);
        this._logger.info(`Health check: http://${host}:${port}/health`);
        this._logger.info(`MCP endpoint: http://${host}:${port}/mcp`);
        resolve();
      });
    });
  }

  /**
   * Stop the server gracefully
   */
  async stop(): Promise<void> {
    this._logger.info('Shutting down...');

    // Close transport
    if (this.transport) {
      await this.transport.close?.();
    }

    // Close HTTP server
    if (this.httpServer) {
      await new Promise<void>((resolve) => {
        this.httpServer!.close(() => resolve());
      });
    }

    // Close storage
    if (this._storage) {
      await this._storage.close();
    }

    this._logger.info('Shutdown complete');
  }
}
