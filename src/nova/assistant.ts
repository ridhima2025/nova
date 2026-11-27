import type { AssistantAction } from './model';

export const prompts = [
  'I feel unsafe', 'Help me plan a journey', 'Find emergency resources',
  'Contact my trusted circle', 'Help me prepare for travel', 'Travel checklist',
] as const;

export function localReply(prompt: string): { text: string; action?: AssistantAction } {
  const value = prompt.toLowerCase();
  if (/unsafe|danger|followed|emergency|sos|threat/.test(value)) return {
    text: 'If you can do so safely, move toward an open, staffed public place. If you need urgent help, use your local emergency number. NOVA can open contact options for you to review.', action: 'sos',
  };
  if (/checklist|passport|visa|pack/.test(value)) return {
    text: 'Check entry requirements with the destination’s official sources. Use your checklist to track documents, bookings and essentials.', action: 'checklist',
  };
  if (/trusted|contact|circle|check.in/.test(value)) return {
    text: 'Choose someone you trust and agree on a check-in time. You can manage contacts here or use SOS to review a call or message.', action: 'contacts',
  };
  if (/prepare|trip|travel plan|international/.test(value)) return {
    text: 'Save your accommodation, transport and important addresses. Review official guidance before departure and keep key details accessible offline.', action: 'trips',
  };
  if (/journey|arrival|commut|route/.test(value)) return {
    text: 'Add a start point, destination and arrival estimate. Choose a check-in interval and decide which trusted contacts you might want to reach.', action: 'journey',
  };
  if (/hospital|police|pharmac|nearby|transport/.test(value)) return {
    text: 'Look up staffed public locations near your area. Check current hours and directions directly in the map listing.', action: 'places',
  };
  return { text: 'For everyday travel, keep important numbers available offline, plan how you will get back, and agree on a check-in with someone you trust. Ask about journeys, nearby resources, trusted contacts or travel preparation for more specific help.' };
}
