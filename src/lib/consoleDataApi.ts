import type {
  ConsoleAccessResponse,
  ConsoleAnalyticsDashboardResponse,
  ConsoleAnalyticsRangePreset,
  ConsoleAskFeedbackPayload,
  ConsoleAskFeedbackResponse,
  ConsoleMeResponse,
  ConsoleOverviewResponse,
  ConsolePrivacyEraseRequest,
  ConsolePrivacyEraseResponse,
  ConsolePrivacyLookupResponse,
  ConsoleQuestionsResponse,
  ConsoleRole,
  ConsoleSafetyLogResponse,
  ConsoleSourceDb,
  ConsoleUserDetailResponse,
  ConsoleUserSortField,
  ConsoleUsersResponse,
  ConsoleVerdictAuditResponse,
} from '../types/consoleData.ts';

export class ConsoleApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ConsoleApiError';
    this.status = status;
    this.code = code;
  }
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    sp.set(k, v === true ? '1' : String(v));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

async function consoleFetchJson<T>(
  path: string,
  idToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as {error?: string};
      if (body?.error) message = body.error;
    } catch {
      // ignore non-json error body
    }
    throw new ConsoleApiError(message, res.status);
  }
  return (await res.json()) as T;
}

async function consoleDownloadBlob(
  path: string,
  idToken: string,
  fallbackFilename: string
): Promise<void> {
  const res = await fetch(path, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (!res.ok) {
    let message = `Download failed (${res.status})`;
    try {
      const body = (await res.json()) as {error?: string};
      if (body?.error) message = body.error;
    } catch {
      // ignore
    }
    throw new ConsoleApiError(message, res.status);
  }

  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const filename = match?.[1] || fallbackFilename;

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const consoleDataApi = {
  getMe(idToken: string): Promise<ConsoleMeResponse> {
    return consoleFetchJson<ConsoleMeResponse>('/api/console/data/me', idToken);
  },

  getOverview(
    idToken: string,
    params: {includeTestData?: boolean; includeBeta1?: boolean}
  ): Promise<ConsoleOverviewResponse> {
    return consoleFetchJson<ConsoleOverviewResponse>(
      `/api/console/data/overview${buildQuery(params)}`,
      idToken
    );
  },

  getAnalytics(
    idToken: string,
    params: {
      preset?: ConsoleAnalyticsRangePreset;
      from?: string;
      to?: string;
      refresh?: boolean;
      includeTestData?: boolean;
      excludeInternal?: boolean;
    }
  ): Promise<ConsoleAnalyticsDashboardResponse> {
    const sp = new URLSearchParams();
    if (params.preset) sp.set('preset', params.preset);
    if (params.from) sp.set('from', params.from);
    if (params.to) sp.set('to', params.to);
    if (params.refresh) sp.set('refresh', '1');
    if (typeof params.excludeInternal === 'boolean') {
      sp.set('excludeInternal', params.excludeInternal ? '1' : '0');
    } else if (params.includeTestData) {
      sp.set('includeTestData', '1');
    }
    const qs = sp.toString();
    return consoleFetchJson<ConsoleAnalyticsDashboardResponse>(
      `/api/console/data/analytics${qs ? `?${qs}` : ''}`,
      idToken
    );
  },

  refreshAnalytics(
    idToken: string,
    params: {
      preset?: ConsoleAnalyticsRangePreset;
      from?: string;
      to?: string;
      includeTestData?: boolean;
      excludeInternal?: boolean;
    }
  ): Promise<ConsoleAnalyticsDashboardResponse> {
    return consoleFetchJson<ConsoleAnalyticsDashboardResponse>(
      '/api/console/data/analytics/refresh',
      idToken,
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    );
  },

  getUsers(
    idToken: string,
    params: {
      cursor?: string | null;
      pageSize?: number;
      search?: string;
      from?: string;
      to?: string;
      language?: string;
      source?: string;
      campaign?: string;
      sortBy?: ConsoleUserSortField;
      sortDir?: 'asc' | 'desc';
      includeTestData?: boolean;
      includeBeta1?: boolean;
    }
  ): Promise<ConsoleUsersResponse> {
    return consoleFetchJson<ConsoleUsersResponse>(
      `/api/console/data/users${buildQuery(params)}`,
      idToken
    );
  },

  getUserDetail(
    idToken: string,
    uid: string,
    sourceDb: ConsoleSourceDb = 'prod'
  ): Promise<ConsoleUserDetailResponse> {
    return consoleFetchJson<ConsoleUserDetailResponse>(
      `/api/console/data/users/${encodeURIComponent(uid)}${buildQuery({sourceDb})}`,
      idToken
    );
  },

  getQuestions(
    idToken: string,
    params: {
      cursor?: string | null;
      pageSize?: number;
      from?: string;
      to?: string;
      area?: string;
      language?: string;
      rating?: string;
      flaggedOnly?: boolean;
      disagreementsOnly?: boolean;
      includeTestData?: boolean;
      includeBeta1?: boolean;
    }
  ): Promise<ConsoleQuestionsResponse> {
    return consoleFetchJson<ConsoleQuestionsResponse>(
      `/api/console/data/questions${buildQuery(params)}`,
      idToken
    );
  },

  submitQuestionFeedback(
    idToken: string,
    askId: string,
    payload: ConsoleAskFeedbackPayload
  ): Promise<ConsoleAskFeedbackResponse> {
    return consoleFetchJson<ConsoleAskFeedbackResponse>(
      `/api/console/data/questions/${encodeURIComponent(askId)}/feedback`,
      idToken,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  auditQuestionVerdicts(
    idToken: string,
    params: {includeTestData?: boolean; includeBeta1?: boolean}
  ): Promise<ConsoleVerdictAuditResponse> {
    return consoleFetchJson<ConsoleVerdictAuditResponse>(
      '/api/console/data/questions/audit-verdicts',
      idToken,
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    );
  },

  getSafetyLog(
    idToken: string,
    params: {
      cursor?: string | null;
      pageSize?: number;
      includeTestData?: boolean;
      includeBeta1?: boolean;
    }
  ): Promise<ConsoleSafetyLogResponse> {
    return consoleFetchJson<ConsoleSafetyLogResponse>(
      `/api/console/data/safety-log${buildQuery(params)}`,
      idToken
    );
  },

  getAccess(idToken: string): Promise<ConsoleAccessResponse> {
    return consoleFetchJson<ConsoleAccessResponse>('/api/console/data/access', idToken);
  },

  addAdmin(
    idToken: string,
    email: string,
    role: ConsoleRole
  ): Promise<ConsoleAccessResponse> {
    return consoleFetchJson<ConsoleAccessResponse>('/api/console/data/access', idToken, {
      method: 'POST',
      body: JSON.stringify({email, role}),
    });
  },

  removeAdmin(idToken: string, id: string): Promise<ConsoleAccessResponse> {
    return consoleFetchJson<ConsoleAccessResponse>(
      `/api/console/data/access/${encodeURIComponent(id)}`,
      idToken,
      {method: 'DELETE'}
    );
  },

  lookupPrivacyUser(idToken: string, phone: string): Promise<ConsolePrivacyLookupResponse> {
    return consoleFetchJson<ConsolePrivacyLookupResponse>(
      '/api/console/data/privacy/lookup',
      idToken,
      {
        method: 'POST',
        body: JSON.stringify({phone}),
      }
    );
  },

  erasePrivacyUser(
    idToken: string,
    payload: ConsolePrivacyEraseRequest
  ): Promise<ConsolePrivacyEraseResponse> {
    return consoleFetchJson<ConsolePrivacyEraseResponse>(
      '/api/console/data/privacy/erase',
      idToken,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  downloadUsersCsv(
    idToken: string,
    params: {
      search?: string;
      from?: string;
      to?: string;
      language?: string;
      source?: string;
      campaign?: string;
      sortBy?: ConsoleUserSortField;
      sortDir?: 'asc' | 'desc';
      includeTestData?: boolean;
      includeBeta1?: boolean;
      bom?: boolean;
    }
  ): Promise<void> {
    return consoleDownloadBlob(
      `/api/console/data/export/users${buildQuery(params)}`,
      idToken,
      'divyantar-users.csv'
    );
  },

  downloadQuestionsCsv(
    idToken: string,
    params: {
      from?: string;
      to?: string;
      area?: string;
      language?: string;
      rating?: string;
      flaggedOnly?: boolean;
      disagreementsOnly?: boolean;
      includeTestData?: boolean;
      includeBeta1?: boolean;
      bom?: boolean;
    }
  ): Promise<void> {
    return consoleDownloadBlob(
      `/api/console/data/export/questions${buildQuery(params)}`,
      idToken,
      'divyantar-questions.csv'
    );
  },

  downloadAllExcelCsv(
    idToken: string,
    params: {includeTestData?: boolean; includeBeta1?: boolean}
  ): Promise<void> {
    return consoleDownloadBlob(
      `/api/console/data/export/all${buildQuery(params)}`,
      idToken,
      'divyantar-all-excel.csv'
    );
  },
};
