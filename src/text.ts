import { botUsername } from './config.js';

export const DARIY_RE =
  /(^|[^А-Яа-яA-Za-zЁё])([Дд]арий|[Дд]ария|[Дд]арию|[Дд]арием|[Дд]арии|[Дд]ари|[Дд]арик|Dariy|dariy|Darius|darius)([^А-Яа-яA-Za-zЁё]|$)/;

export function hasBotMention(text: string): boolean {
  if (!botUsername) {
    return false;
  }

  return text.toLowerCase().includes(`@${botUsername.toLowerCase()}`);
}

export function cleanTriggerText(text: string): string {
  let cleaned = text;

  if (botUsername) {
    cleaned = cleaned.replaceAll(new RegExp(`@${escapeRegExp(botUsername)}`, 'gi'), '');
  }

  cleaned = cleaned.replace(DARIY_RE, ' ');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();

  return cleaned || text.trim();
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
