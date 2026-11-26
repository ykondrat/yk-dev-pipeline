'use strict';

// Minimal JSON Schema (draft-07 subset) validator — zero dependencies.
// Covers exactly what pipeline-state.schema.json uses: type, required,
// properties, additionalProperties (bool or schema), enum, const, pattern,
// minLength, minimum, maximum, items, uniqueItems, local $ref
// (#/definitions/...), not, format: date-time.
// Returns a list of human-readable errors ([] = valid).

const { isNil, getPath } = require('./cli-util');

const DATE_TIME_RE = new RegExp(
  String.raw`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?` +
    String.raw`(Z|[+-]\d{2}:?\d{2})$`,
);
const MAX_SHOWN_CHARS = 60;
const ELLIPSIS = '...';

const typeOf = (value) => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
};

const matchesType = (value, type) => {
  const actual = typeOf(value);
  if (type === 'number') return actual === 'number' || actual === 'integer';
  return actual === type;
};

const resolveRef = (root, ref) => {
  if (!ref.startsWith('#/')) throw new Error(`unsupported $ref ${ref}`);
  return getPath(root, ref.slice(2).split('/'));
};

const show = (value) => {
  const text = JSON.stringify(value);
  if (!text || text.length <= MAX_SHOWN_CHARS) return text;
  return `${text.slice(0, MAX_SHOWN_CHARS - ELLIPSIS.length)}${ELLIPSIS}`;
};

const sameJson = (left, right) =>
  JSON.stringify(left) === JSON.stringify(right);

const checkType = (schema, value, at) => {
  if (!schema.type) return [];
  const types = [].concat(schema.type);
  if (types.some((type) => matchesType(value, type))) return [];
  const got = `${typeOf(value)} ${show(value)}`;
  return [`${at}: expected ${types.join('|')}, got ${got}`];
};

const checkEnumAndConst = (schema, value, ctx) => {
  const errors = [];
  const isListed =
    !schema.enum || schema.enum.some((option) => sameJson(option, value));
  if (!isListed) {
    const options = schema.enum.map(show).join(', ');
    errors.push(`${ctx.at}: ${show(value)} is not one of ${options}`);
  }
  if ('const' in schema && !sameJson(schema.const, value)) {
    errors.push(`${ctx.at}: must be ${show(schema.const)}`);
  }
  return errors;
};

const checkString = (schema, value, ctx) => {
  if (typeof value !== 'string') return [];
  const errors = [];
  if (!isNil(schema.minLength) && value.length < schema.minLength) {
    errors.push(`${ctx.at}: shorter than ${schema.minLength}`);
  }
  if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
    errors.push(`${ctx.at}: ${show(value)} does not match ${schema.pattern}`);
  }
  if (schema.format === 'date-time' && !DATE_TIME_RE.test(value)) {
    errors.push(`${ctx.at}: ${show(value)} is not an ISO-8601 date-time`);
  }
  return errors;
};

const checkNumber = (schema, value, ctx) => {
  if (typeof value !== 'number') return [];
  const errors = [];
  if (!isNil(schema.minimum) && value < schema.minimum) {
    errors.push(`${ctx.at}: below ${schema.minimum}`);
  }
  if (!isNil(schema.maximum) && value > schema.maximum) {
    errors.push(`${ctx.at}: above ${schema.maximum}`);
  }
  return errors;
};

const checkArray = (schema, value, ctx) => {
  if (!Array.isArray(value)) return [];
  const errors = schema.items
    ? value.flatMap((item, index) =>
        validate(schema.items, item, ctx.root, `${ctx.at}[${index}]`),
      )
    : [];
  if (schema.uniqueItems) {
    const seen = new Set(value.map((item) => JSON.stringify(item)));
    if (seen.size !== value.length) {
      errors.push(`${ctx.at}: items must be unique`);
    }
  }
  return errors;
};

const checkProperty = (schema, field, ctx) => {
  const props = schema.properties || {};
  const at = `${ctx.at}.${field.key}`;
  if (field.key in props) {
    return validate(props[field.key], field.value, ctx.root, at);
  }
  const extra = schema.additionalProperties;
  if (extra === false) return [`${ctx.at}: unknown field "${field.key}"`];
  if (typeof extra === 'object') {
    return validate(extra, field.value, ctx.root, at);
  }
  return [];
};

const checkObject = (schema, value, ctx) => {
  if (typeOf(value) !== 'object') return [];
  const missing = (schema.required || [])
    .filter((key) => !(key in value))
    .map((key) => `${ctx.at}: missing required "${key}"`);
  const fieldErrors = Object.keys(value).flatMap((key) =>
    checkProperty(schema, { key, value: value[key] }, ctx),
  );
  return [...missing, ...fieldErrors];
};

const checkNot = (schema, value, ctx) => {
  if (!schema.not) return [];
  const subErrors = validate(schema.not, value, ctx.root, ctx.at);
  if (subErrors.length) return [];
  const reason = schema.not.description || 'matches a forbidden shape';
  return [`${ctx.at}: ${reason}`];
};

const VALUE_CHECKS = [
  checkEnumAndConst,
  checkString,
  checkNumber,
  checkArray,
  checkObject,
  checkNot,
];

const validate = (schema, value, root = schema, at = '$') => {
  if (schema === true || isNil(schema)) return [];
  if (schema === false) return [`${at}: not allowed`];
  if (schema.$ref) {
    return validate(resolveRef(root, schema.$ref), value, root, at);
  }
  const typeErrors = checkType(schema, value, at);
  if (typeErrors.length) return typeErrors;
  const ctx = { root, at };
  return VALUE_CHECKS.flatMap((check) => check(schema, value, ctx));
};

module.exports = { validate };
