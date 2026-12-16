import { readFileSync } from 'node:fs';
import path from 'node:path';
import Ajv2020, { type ErrorObject, type ValidateFunction } from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { parse } from 'yaml';

/**
 * Validates API responses against contract/openapi.yaml.
 *
 * OpenAPI 3.1 schemas are JSON Schema 2020-12, so Ajv can use them as they are. The only change:
 * component refs (#/components/schemas/X) are re-pointed to $defs so the schemas can be loaded
 * on their own, without the rest of the OpenAPI document.
 */

const CONTRACT_PATH = path.resolve(__dirname, '../../contract/openapi.yaml');

interface MediaType {
  schema?: unknown;
}
interface ResponseObject {
  $ref?: string;
  content?: Record<string, MediaType>;
}
interface OpenApiDocument {
  paths: Record<string, Record<string, { responses?: Record<string, ResponseObject> }>>;
  components: {
    schemas: Record<string, unknown>;
    responses: Record<string, ResponseObject>;
    examples: Record<string, { value: unknown }>;
  };
}

export function loadContract(): OpenApiDocument {
  return parse(readFileSync(CONTRACT_PATH, 'utf8')) as OpenApiDocument;
}

export type SchemaName =
  | 'ActivityRankingsResponse'
  | 'LocationSearchResponse'
  | 'LocationCandidatesResponse'
  | 'Problem'
  | 'Health';

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

const toDefs = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value).replaceAll('#/components/schemas/', 'contract#/$defs/'),
  ) as unknown;

function buildAjv(contract: OpenApiDocument): Ajv2020 {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  addFormats(ajv);
  const $defs = JSON.parse(
    JSON.stringify(contract.components.schemas).replaceAll('#/components/schemas/', '#/$defs/'),
  ) as Record<string, unknown>;
  ajv.addSchema({ $id: 'contract', $defs });
  return ajv;
}

/** Validates data against one named schema. */
export function createContractValidator(contract: OpenApiDocument = loadContract()) {
  const ajv = buildAjv(contract);
  return (schema: SchemaName, data: unknown): ValidationResult => {
    const validate = ajv.getSchema(`contract#/$defs/${schema}`);
    if (!validate) throw new Error(`Unknown schema "${schema}" in contract/openapi.yaml`);
    const valid = validate(data) as boolean;
    return { valid, errors: (validate.errors ?? []).map(formatError) };
  };
}

export interface ObservedResponse {
  method: string;
  /** The concrete path, e.g. /v1/locations/3027301/activity-rankings. */
  path: string;
  status: number;
  contentType: string | undefined;
  body: unknown;
}

/**
 * Validates a whole response the way a reviewer would read the contract: is this status
 * documented for this operation, with this media type, and does the body match its schema?
 */
export function createResponseValidator(contract: OpenApiDocument = loadContract()) {
  const ajv = buildAjv(contract);
  const compiled = new Map<string, ValidateFunction>();
  const templates = Object.keys(contract.paths).map((template) => ({
    template,
    pattern: new RegExp(`^${template.replace(/\{[^}]+\}/g, '[^/]+')}$`),
  }));

  return (observed: ObservedResponse): ValidationResult => {
    const operationName = `${observed.method} ${observed.path}`;
    const template = templates.find(({ pattern }) => pattern.test(observed.path))?.template;
    if (!template) return fail(`${operationName} is not in the contract`);
    const operation = contract.paths[template]?.[observed.method.toLowerCase()];
    let response = operation?.responses?.[String(observed.status)];
    if (!response) {
      return fail(`HTTP ${observed.status} is not documented for ${observed.method} ${template}`);
    }
    if (response.$ref) {
      response = contract.components.responses[response.$ref.split('/').pop() ?? ''];
    }
    const mediaTypes = Object.keys(response?.content ?? {});
    if (mediaTypes.length === 0) return { valid: true, errors: [] };
    const mediaType = observed.contentType?.split(';')[0]?.trim().toLowerCase();
    if (!mediaType || !mediaTypes.includes(mediaType)) {
      return fail(
        `content type "${String(observed.contentType)}" is not documented for HTTP ` +
          `${observed.status} (expected ${mediaTypes.join(' or ')})`,
      );
    }
    const key = `${template} ${observed.status} ${mediaType}`;
    let validate = compiled.get(key);
    if (!validate) {
      validate = ajv.compile(toDefs(response?.content?.[mediaType]?.schema ?? {}) as object);
      compiled.set(key, validate);
    }
    const valid = validate(observed.body);
    return { valid, errors: (validate.errors ?? []).map(formatError) };
  };
}

const fail = (error: string): ValidationResult => ({ valid: false, errors: [error] });

function formatError(e: ErrorObject): string {
  return `${e.instancePath || '(root)'} ${e.message ?? ''}`.trim();
}
