import { journeyStatus, type Journey, type AssistantAction } from './model';

export const prompts = [
  'I feel unsafe', 'Help me plan a journey', 'Find emergency resources',
  'Contact my trusted circle', 'Help me prepare for travel', 'Travel checklist', 'Journey status', 'How do I check in?',
] as const;

export function localReply(prompt: string, journey?: Journey, now = Date.now()): { text: string; action?: AssistantAction } {
  const value = prompt.toLowerCase();
  const hindi = /[\u0900-\u097f]/.test(value);
  if (hindi && /असुरक्षित|खतरा|मदद|आपात/.test(value)) return {
    text: 'अगर सुरक्षित हो, तो किसी खुले सार्वजनिक स्थान पर जाएँ जहाँ कर्मचारी हों। तुरंत मदद चाहिए तो स्थानीय आपातकालीन नंबर पर कॉल करें। संपर्क विकल्प देखने के लिए SOS खोलें।', action: 'sos',
  };
  if (/journey status|my journey|check.in|यात्रा की स्थिति|चेक.?इन/.test(value)) {
    if (!journey) return { text: hindi ? 'अभी कोई सक्रिय यात्रा नहीं है। नई यात्रा में आगमन का समय तय करें।' :
      'There is no active journey. Start one to set an arrival time and a check-in interval.', action: 'journey' };
    const status = journeyStatus(journey, now);
    const detail = hindi
      ? { active: 'सक्रिय', overdue: 'आगमन की पुष्टि बाकी है', missed: 'आगमन की पुष्टि नहीं हुई', paused: 'अलर्ट रुके हैं', cancelled: 'रद्द', completed: 'पूरी' }[status]
      : { active: 'Active', overdue: 'Awaiting arrival confirmation', missed: 'Missed arrival', paused: 'Alerts paused', cancelled: 'Cancelled', completed: 'Completed' }[status];
    return { text: hindi ? detail + '। सुरक्षित हैं तो यात्रा खोलकर चेक-इन या आगमन की पुष्टि करें।' :
      journey.destination + ': ' + detail + '. Open the journey to check in, confirm arrival, or review your options.', action: 'journey-status' };
  }
  if (hindi) return { text: 'मैं ऑफ़लाइन यात्रा सहायक हूँ। आप यात्रा की स्थिति, चेक-इन या मदद के बारे में पूछ सकते हैं।', action: 'journey-status' };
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
