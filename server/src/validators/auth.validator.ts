import { AppError } from '../utils/AppError';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_POLICY_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,128}$/;

export interface SignupInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateSignupInput(body: unknown): SignupInput {
  if (!isPlainObject(body)) {
    throw new AppError('Request body must be a JSON object.', 400);
  }

  const errors: Record<string, string> = {};

  const rawName = typeof body.name === 'string' ? body.name.trim() : '';
  if (!rawName) {
    errors.name = 'Name is required.';
  } else if (rawName.length < 2) {
    errors.name = 'Name must be at least 2 characters long.';
  } else if (rawName.length > 80) {
    errors.name = 'Name must be at most 80 characters long.';
  }

  const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!rawEmail) {
    errors.email = 'Email is required.';
  } else if (rawEmail.length > 254 || !EMAIL_REGEX.test(rawEmail)) {
    errors.email = 'Please provide a valid email address.';
  }

  const rawPassword = typeof body.password === 'string' ? body.password : '';
  if (!rawPassword) {
    errors.password = 'Password is required.';
  } else if (!PASSWORD_POLICY_REGEX.test(rawPassword)) {
    errors.password =
      'Password must be 8-128 characters and include uppercase, lowercase, number, and special character.';
  }

  if (Object.keys(errors).length > 0) {
    throw new AppError('Validation failed.', 400, errors);
  }

  // Intentionally ignore any `role` property supplied by the client.
  return {
    name: rawName,
    email: rawEmail,
    password: rawPassword,
  };
}

export function validateLoginInput(body: unknown): LoginInput {
  if (!isPlainObject(body)) {
    throw new AppError('Request body must be a JSON object.', 400);
  }

  const errors: Record<string, string> = {};

  const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!rawEmail) {
    errors.email = 'Email is required.';
  } else if (!EMAIL_REGEX.test(rawEmail)) {
    errors.email = 'Please provide a valid email address.';
  }

  const rawPassword = typeof body.password === 'string' ? body.password : '';
  if (!rawPassword) {
    errors.password = 'Password is required.';
  }

  if (Object.keys(errors).length > 0) {
    throw new AppError('Validation failed.', 400, errors);
  }

  return {
    email: rawEmail,
    password: rawPassword,
  };
}

export function isStrongPassword(password: string): boolean {
  return PASSWORD_POLICY_REGEX.test(password);
}
