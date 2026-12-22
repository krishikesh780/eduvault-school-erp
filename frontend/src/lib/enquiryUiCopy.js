/** Short on-screen acknowledgement after a public enquiry submit (toast). */
export const ENQUIRY_TOAST_MS = 4500;

export function enquiryToastMessage(json, brandName = '') {
  const fromApi = String(json?.message || '').trim();
  if (fromApi) return fromApi;
  const brand = String(brandName || '').trim() || 'our team';
  return `Dear Guest, thank you! ${brand} will contact you shortly. Kind regards, ${brand}.`;
}

export function showEnquiryReceivedToast(toast, json, brandName = '') {
  toast.success(enquiryToastMessage(json, brandName), { duration: ENQUIRY_TOAST_MS });
}