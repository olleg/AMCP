import type { z } from 'zod';
import type { ToolDefinition, ToolHandler, ToolResponse, RequestContext } from '../types.js';

/**
 * Fluent builder for creating MCP tool definitions
 */
export class ToolBuilder<TInput = unknown, TOutput = unknown> {
  private _name: string;
  private _description: string = '';
  private _inputSchema?: z.ZodType<TInput>;
  private _outputSchema?: z.ZodType<TOutput>;
  private _handler?: ToolHandler<TInput, TOutput>;

  constructor(name: string) {
    this._name = name;
  }

  /**
   * Set tool description
   */
  description(description: string): this {
    this._description = description;
    return this;
  }

  /**
   * Set input schema (Zod schema)
   */
  input<T>(schema: z.ZodType<T>): ToolBuilder<T, TOutput> {
    (this as unknown as ToolBuilder<T, TOutput>)._inputSchema = schema;
    return this as unknown as ToolBuilder<T, TOutput>;
  }

  /**
   * Set output schema (optional, for documentation)
   */
  output<T>(schema: z.ZodType<T>): ToolBuilder<TInput, T> {
    (this as unknown as ToolBuilder<TInput, T>)._outputSchema = schema;
    return this as unknown as ToolBuilder<TInput, T>;
  }

  /**
   * Set handler function
   */
  handler(fn: ToolHandler<TInput, TOutput>): this {
    this._handler = fn;
    return this;
  }

  /**
   * Build the tool definition
   */
  build(): ToolDefinition<TInput, TOutput> {
    if (!this._inputSchema) {
      throw new Error(`Tool "${this._name}" must have an input schema`);
    }
    if (!this._handler) {
      throw new Error(`Tool "${this._name}" must have a handler`);
    }
    if (!this._description) {
      throw new Error(`Tool "${this._name}" must have a description`);
    }

    return {
      name: this._name,
      description: this._description,
      inputSchema: this._inputSchema,
      outputSchema: this._outputSchema,
      handler: this._handler,
    };
  }
}

/**
 * Helper to create a simple text response
 */
export function textResponse(text: string): ToolResponse {
  return {
    content: [{ type: 'text', text }],
  };
}

/**
 * Helper to create a JSON response
 */
export function jsonResponse<T>(data: T): ToolResponse<T> {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

/**
 * Helper to create an error response
 */
export function errorResponse(message: string, code?: string): ToolResponse {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({ error: { message, code } }, null, 2),
      },
    ],
    isError: true,
  };
}
