import { NextResponse } from "next/server";

import { requireCurrentUser } from "@/lib/server/auth";
import {
  resolveCorrelationId,
  withCorrelationId,
} from "@/lib/server/correlation";
import {
  classifyDatabaseError,
  DATABASE_UNAVAILABLE_BODY,
} from "@/lib/server/db-errors";
import { logDatabaseFailure, logUnexpectedError } from "@/lib/server/logger";
import {
  ReportAuthorizationError,
  ReportValidationError,
  exportAttendanceCsv,
  exportMembersCsv,
  exportPaymentsCsv,
} from "@/lib/server/reports";

/**
 * CSV export download (Workstream E).
 *
 * GET /app/org/reports/export?type=members|payments|attendance
 *     [&from=YYYY-MM-DD&to=YYYY-MM-DD]
 *
 * Authorization lives in the export service functions: the organization
 * is resolved from the authenticated user's own membership, TRAINER is
 * denied the payments export, and every row is pinned to that gym — the
 * `type` and date query params can never steer the export to another
 * organization. The response is a download (no-store) so a shared
 * machine never caches one gym's member data for the next user.
 */
export async function GET(request: Request) {
  const requestId = resolveCorrelationId(request);
  // Outside the try below on purpose: requireCurrentUser redirects
  // unauthenticated visitors via a thrown NEXT_REDIRECT, which must
  // propagate to Next.js — catching it here would turn it into a 500.
  const user = await requireCurrentUser();
  try {
    const params = new URL(request.url).searchParams;
    const type = params.get("type");
    const from = params.get("from") ?? undefined;
    const to = params.get("to") ?? undefined;

    let result;
    if (type === "members") {
      result = await exportMembersCsv(user.id);
    } else if (type === "payments") {
      result = await exportPaymentsCsv(user.id, from, to);
    } else if (type === "attendance") {
      result = await exportAttendanceCsv(user.id, from, to);
    } else {
      return withCorrelationId(
        NextResponse.json({ error: "Unknown export type." }, { status: 400 }),
        requestId,
      );
    }

    return withCorrelationId(
      new NextResponse(result.csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${result.filename}"`,
          "Cache-Control": "no-store",
        },
      }),
      requestId,
    );
  } catch (error) {
    if (error instanceof ReportValidationError) {
      return withCorrelationId(
        NextResponse.json({ error: error.message }, { status: 400 }),
        requestId,
      );
    }
    if (error instanceof ReportAuthorizationError) {
      return withCorrelationId(
        NextResponse.json(
          { error: "You do not have permission to export this data." },
          { status: 403 },
        ),
        requestId,
      );
    }
    if (classifyDatabaseError(error)) {
      logDatabaseFailure({
        boundary: "GET /app/org/reports/export",
        requestId,
        error,
      });
      return withCorrelationId(
        NextResponse.json(DATABASE_UNAVAILABLE_BODY, { status: 503 }),
        requestId,
      );
    }
    logUnexpectedError({
      boundary: "GET /app/org/reports/export",
      requestId,
      error,
    });
    return withCorrelationId(
      NextResponse.json(
        { error: "Could not generate the export. Please try again." },
        { status: 500 },
      ),
      requestId,
    );
  }
}
