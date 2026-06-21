import { describe, it } from 'node:test';
import assert from 'node:assert';
import { authMiddleware } from '../src/auth.js';
import { config } from '../src/config.js';
import type { Request, Response, NextFunction } from 'express';

describe('authMiddleware', () => {
  it('allows requests with valid token', () => {
    let nextCalled = false;
    const req = {
      headers: { authorization: `Bearer ${config.authToken}` },
    } as unknown as Request;
    const res = {} as Response;
    const next = () => {
      nextCalled = true;
    };

    authMiddleware(req, res, next as NextFunction);
    assert.equal(nextCalled, true);
  });

  it('rejects requests with missing token', () => {
    let statusCode = 0;
    const req = { headers: {} } as Request;
    const res = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json() {
        return this;
      },
    } as unknown as Response;

    authMiddleware(req, res, (() => {}) as NextFunction);
    assert.equal(statusCode, 401);
  });

  it('rejects requests with invalid token', () => {
    let statusCode = 0;
    const req = { headers: { authorization: 'Bearer invalid-token' } } as Request;
    const res = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json() {
        return this;
      },
    } as unknown as Response;

    authMiddleware(req, res, (() => {}) as NextFunction);
    assert.equal(statusCode, 401);
  });
});
