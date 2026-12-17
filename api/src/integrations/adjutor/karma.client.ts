import axios, { isAxiosError } from 'axios';
import { config } from '../../config';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { clock } from '../../lib/clock';

export interface KarmaResult {
  identity: string;
  blacklisted: boolean;
  reason: string | null;
  checkedAt: string;
}

interface KarmaResponse {
  status: string;
  message: string;
  data: { karma_identity: string; reason: string | null } | null;
}

const http = axios.create({
  baseURL: config.adjutor.baseUrl,
  headers: { Authorization: `Bearer ${config.adjutor.apiKey}`, Accept: 'application/json' },
});

export async function checkKarma(identity: string): Promise<KarmaResult> {
  const checkedAt = clock.now().toISOString();
  try {
    const { data } = await http.get<KarmaResponse>(`/verification/karma/${encodeURIComponent(identity)}`, {
      signal: AbortSignal.timeout(3200),
      timeout: 3200,
      maxRedirects: 0,
    });
    if (data.status !== 'success' || !data.data?.karma_identity) throw new Error('Invalid Karma response');
    return { identity, blacklisted: true, reason: data.data.reason ?? null, checkedAt };
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 404 && error.response.data?.data === null) {
      return { identity, blacklisted: false, reason: null, checkedAt };
    }
    logger.warn('karma lookup unavailable');
    throw new AppError(503, 'KARMA_UNAVAILABLE', 'We could not verify your identity. Try again later.');
  }
}
