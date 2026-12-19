import { looksEnglish } from './language.ts';

export interface BotVoice {
  name: string;
  company: string;
  tone: string;
}

const only = (pattern: string) => new RegExp(`^(?:${pattern})[\\s!.,:;)?😊👋🙂❤️]*$`, 'iu');
const GREETING = only('(hej|hejsa|hey|hi|hello|goddag|godmorgen|god morgen|godaften|god aften|dav|halløj|mojn)( (med dig|der|there|igen|maja))?');
const THANKS = only('((mange |tusind |ok |okay |super |perfekt |fedt )*tak( for (hjælpen|det|svaret|info))?( skal du have)?|thanks?( you)?( so much)?|thx)');
const BYE = only('(farvel|hej hej|vi ses|ha(v)? en god dag|bye|goodbye)');
const OK = only('(ok|okay|fint|super|perfekt|fedt|godt|nice|great|forstået)');
const ARE_YOU_AI =
  /\b(er du|taler jeg med|skriver jeg med|are you)\b.{0,25}\b(robot|bot|ai|kunstig|menneske|rigtig person|computer|chatgpt|human|real person)\b/iu;
const HUMAN =
  /\b(tale?|snakke?|skrive?|chatte?|talk|speak)\b.{0,20}\b(med|to|with)\b.{0,20}\b(menneske|person|medarbejder|en rigtig|human|someone)\b/iu;

export interface SmalltalkReply {
  text: string;
  askForEmail: boolean;
}

/** Greetings and "are you a robot?" get fixed answers: instant, free and always truthful. */
export function smalltalk(message: string, { name, company, tone }: BotVoice): SmalltalkReply | null {
  const text = message.trim();
  const english = looksEnglish(text) || /^(hi|hello|thanks?|thank you|bye|goodbye|great)\b/i.test(text);
  const formal = tone === 'formel';
  const reply = (da: string, en: string, askForEmail = false) => ({ text: english ? en : da, askForEmail });

  if (ARE_YOU_AI.test(text)) {
    return reply(
      `Jeg er en AI og ikke et menneske. Jeg svarer ud fra det, der står på hjemmesiden for ${company}, og siger til, når jeg ikke kender svaret.`,
      `I'm an AI, not a human. I answer from what is on the ${company} website, and I'll say so when I don't know.`,
    );
  }
  if (HUMAN.test(text)) {
    return reply(
      `Jeg er en AI, men jeg kan sende din besked videre. Skriv din e-mail herunder, så kan ${company} svare dig.`,
      `I'm an AI, but I can pass your message on. Leave your e-mail below so ${company} can reply.`,
      true,
    );
  }
  if (GREETING.test(text)) {
    return reply(
      formal ? `Goddag. Jeg er ${name}, AI-assistent for ${company}. Hvad kan jeg hjælpe med?` : `Hej! Jeg er ${name}, en AI-assistent for ${company}. Hvad vil du gerne vide?`,
      `Hi! I'm ${name}, an AI assistant for ${company}. What would you like to know?`,
    );
  }
  if (THANKS.test(text)) return reply(formal ? 'Selv tak.' : 'Selv tak! Skriv endelig, hvis der er mere.', "You're welcome!");
  if (BYE.test(text)) return reply('Hav en god dag!', 'Have a nice day!');
  if (OK.test(text)) return reply('Godt. Skriv, hvis der er andet, jeg kan hjælpe med.', 'Good. Let me know if there is anything else.');
  return null;
}
