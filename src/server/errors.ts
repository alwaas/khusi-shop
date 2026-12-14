import { NextResponse } from "next/server";
import { ZodError } from "zod";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function jsonError(err: unknown): NextResponse {
  if (err instanceof AppError) {
    return NextResponse.json(
      {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      },
      { status: err.statusCode }
    );
  }

  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: err.errors[0]?.message || "Invalid input payload",
          details: err.errors.map((e) => ({
            path: e.path.join("."),
            message: e.message,
          })),
        },
      },
      { status: 400 }
    );
  }

  console.error("[API_ERROR]", err);
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected internal error occurred",
      },
    },
    { status: 500 }
  );
}

/**
 * Serializes objects containing BigInt fields safely for JSON API responses.
 */
export function serializeJson<T>(data: T): unknown {
  return JSON.parse(
    JSON.stringify(data, (_key, value) => {
      if (typeof value === "bigint") {
        const abs = value < 0n ? -value : value;
        if (abs <= BigInt(Number.MAX_SAFE_INTEGER)) {
          return Number(value);
        }
        return value.toString();
      }
      return value;
    })
  );
}

export function jsonOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(serializeJson(data), { status });
}
