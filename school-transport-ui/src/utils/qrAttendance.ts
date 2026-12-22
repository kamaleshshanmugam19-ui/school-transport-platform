export interface ParsedQrPayload {
  studentId?: string;
  busId?: string;
  timestamp?: number;
  rawText: string;
}

function getNormalizedBasePrefix(): string {
  const raw =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : '/';
  const clean = raw.replace(/\/+$/, '');
  return clean === '' || clean === '/' ? '' : clean;
}

export function buildStudentQrUrl(studentId: string, busId: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:5173';
  const basePrefix = getNormalizedBasePrefix();
  const params = new URLSearchParams({
    scanStudentId: studentId,
    busId,
  });
  return `${origin}${basePrefix}/driver?${params.toString()}`;
}

export function buildStudentQrPayload(
  studentId: string,
  busId: string,
  timestamp?: number,
): string {
  if (typeof timestamp === 'number' && Number.isFinite(timestamp)) {
    return JSON.stringify({
      studentId,
      busId,
      timestamp,
    });
  }
  return buildStudentQrUrl(studentId, busId);
}

export function formatAttendanceClock(timestamp?: number): string {
  if (!timestamp) return '—';
  return new Date(timestamp).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function parseScannedQrInput(raw: string): ParsedQrPayload {
  const trimmed = raw.trim();
  if (!trimmed) return { rawText: '' };

  if (
    /^https?:\/\//i.test(trimmed) ||
    trimmed.includes('/driver?') ||
    trimmed.startsWith('?') ||
    trimmed.includes('scanStudentId=')
  ) {
    try {
      const normalizedInput = trimmed.includes('://')
        ? trimmed
        : trimmed.startsWith('/') || trimmed.startsWith('?')
          ? `http://localhost${trimmed.startsWith('?') ? `/driver${trimmed}` : trimmed}`
          : `http://localhost/driver?${trimmed}`;
      const url = new URL(normalizedInput);
      const studentId =
        url.searchParams.get('scanStudentId')?.trim() ||
        url.searchParams.get('studentId')?.trim() ||
        undefined;
      const busId = url.searchParams.get('busId')?.trim() || undefined;
      if (studentId || busId) {
        return {
          studentId,
          busId,
          rawText: trimmed,
        };
      }
    } catch {
      // Fall through to JSON / plain code parsing
    }
  }

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        studentId?: unknown;
        busId?: unknown;
        timestamp?: unknown;
      };
      return {
        studentId:
          typeof parsed.studentId === 'string'
            ? parsed.studentId.trim()
            : undefined,
        busId:
          typeof parsed.busId === 'string' ? parsed.busId.trim() : undefined,
        timestamp:
          typeof parsed.timestamp === 'number' ? parsed.timestamp : undefined,
        rawText: trimmed,
      };
    } catch {
      // Fall through to plain code parsing
    }
  }

  return { rawText: trimmed };
}
