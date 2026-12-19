import type { ChatEvent, MenuNode } from '../shared/types.ts';

const OFFLINE = 'Der er ikke forbindelse lige nu. Prøv igen om lidt.';

async function post(url: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      signal: signal ?? null,
    });
  } catch {
    throw new Error(OFFLINE);
  }
  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error ?? OFFLINE);
  }
  return response;
}

export interface Question {
  siteKey: string;
  message: string;
  conversationId?: string | undefined;
}

/** EventSource can't send a body, so the stream is read by hand. */
export async function* ask(base: string, question: Question, signal: AbortSignal): AsyncGenerator<ChatEvent> {
  const response = await post(`${base}/api/chat`, question, signal);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += value;
    const events = buffer.split('\n\n');
    buffer = events.pop()!;
    for (const event of events) {
      const data = event.split('\n').find((line) => line.startsWith('data:'));
      if (data) yield JSON.parse(data.slice(5)) as ChatEvent;
    }
  }
}

export interface LeadForm {
  siteKey: string;
  conversationId?: string | undefined;
  email: string;
  message: string;
}

export const sendLead = (base: string, lead: LeadForm) => post(`${base}/api/leads`, lead);

export interface MenuClick {
  siteKey: string;
  node: string;
  conversationId?: string | undefined;
}

export async function openMenu(base: string, click: MenuClick, signal: AbortSignal): Promise<{ node: MenuNode; conversationId?: string }> {
  return (await post(`${base}/api/menu`, click, signal)).json();
}

export interface Feedback {
  siteKey: string;
  conversationId: string;
  helpful: boolean;
}

export const sendFeedback = (base: string, feedback: Feedback) => post(`${base}/api/feedback`, feedback);
