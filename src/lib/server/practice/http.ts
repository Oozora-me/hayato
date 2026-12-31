import { NextResponse } from 'next/server';
import { errorMessage } from '@/lib/server/api';
import { PracticeSessionError } from './sessions';
import { PracticeSystemError } from './systems';

export function practiceApiError(error: unknown): NextResponse {
  if (error instanceof PracticeSessionError) {
    return NextResponse.json({ error: error.message, code: error.code, ...(error.details !== undefined ? { details: error.details } : {}) }, { status: error.status });
  }
  if (error instanceof PracticeSystemError) {
    return NextResponse.json({ error: error.message, code: error.code, ...(error.issues ? { details: error.issues } : {}) }, { status: error.status });
  }
  console.error('[practice api]', error);
  return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
}

export function jsonOk(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}
