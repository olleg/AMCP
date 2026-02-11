import type { z } from 'zod';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyZodDef = any;

/**
 * Convert a Zod schema to JSON Schema format for MCP SDK
 * This is a simplified converter that handles common Zod types
 */
export function zodToJsonSchema(schema: z.ZodType<unknown>): Record<string, unknown> {
  const def: AnyZodDef = (schema as unknown as { _def: AnyZodDef })._def;
  const typeName: string = def.typeName;

  switch (typeName) {
    case 'ZodObject': {
      const shape = def.shape();
      const properties: Record<string, unknown> = {};
      const required: string[] = [];

      for (const [key, value] of Object.entries(shape)) {
        properties[key] = zodToJsonSchema(value as z.ZodType);

        // Check if field is required (not optional)
        const valueDef: AnyZodDef = (value as unknown as { _def: AnyZodDef })._def;
        if (valueDef.typeName !== 'ZodOptional' && valueDef.typeName !== 'ZodDefault') {
          required.push(key);
        }
      }

      return {
        type: 'object',
        properties,
        required: required.length > 0 ? required : undefined,
      };
    }

    case 'ZodString': {
      const result: Record<string, unknown> = { type: 'string' };
      const checks = def.checks || [];

      for (const check of checks) {
        if (check.kind === 'min') result.minLength = check.value;
        if (check.kind === 'max') result.maxLength = check.value;
        if (check.kind === 'email') result.format = 'email';
        if (check.kind === 'url') result.format = 'uri';
        if (check.kind === 'regex') result.pattern = String(check.regex);
      }

      if (def.description) result.description = def.description;

      return result;
    }

    case 'ZodNumber': {
      const result: Record<string, unknown> = { type: 'number' };
      const checks = def.checks || [];

      for (const check of checks) {
        if (check.kind === 'min') result.minimum = check.value;
        if (check.kind === 'max') result.maximum = check.value;
        if (check.kind === 'int') result.type = 'integer';
      }

      if (def.description) result.description = def.description;

      return result;
    }

    case 'ZodBoolean': {
      const result: Record<string, unknown> = { type: 'boolean' };
      if (def.description) result.description = def.description;
      return result;
    }

    case 'ZodArray': {
      const result: Record<string, unknown> = {
        type: 'array',
        items: zodToJsonSchema(def.type),
      };

      if (def.minLength) result.minItems = def.minLength.value;
      if (def.maxLength) result.maxItems = def.maxLength.value;
      if (def.description) result.description = def.description;

      return result;
    }

    case 'ZodEnum': {
      return {
        type: 'string',
        enum: def.values,
      };
    }

    case 'ZodOptional': {
      const result = zodToJsonSchema(def.innerType);
      // Preserve description from optional wrapper
      if (def.description) result.description = def.description;
      return result;
    }

    case 'ZodDefault': {
      const result = zodToJsonSchema(def.innerType);
      result.default = def.defaultValue();
      // Preserve description from default wrapper
      if (def.description) result.description = def.description;
      return result;
    }

    case 'ZodNullable': {
      const inner = zodToJsonSchema(def.innerType);
      return {
        oneOf: [inner, { type: 'null' }],
      };
    }

    case 'ZodUnion': {
      return {
        oneOf: def.options.map((opt: z.ZodType) => zodToJsonSchema(opt)),
      };
    }

    case 'ZodLiteral': {
      return {
        const: def.value,
      };
    }

    case 'ZodRecord': {
      return {
        type: 'object',
        additionalProperties: zodToJsonSchema(def.valueType),
      };
    }

    case 'ZodEffects': {
      // Handle .refine() and .transform()
      return zodToJsonSchema(def.schema);
    }

    default:
      // Fallback for unknown types
      return {};
  }
}
