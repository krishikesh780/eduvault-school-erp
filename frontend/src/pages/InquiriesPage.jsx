import React from 'react';
import { Inbox } from 'lucide-react';
import EnquiryEmailDelivery from '../components/EnquiryEmailDelivery';
import WebsiteInquiriesPanel from '../components/WebsiteInquiriesPanel';

/** Communication → Inquiries: every admission enquiry from the public website. */
export default function InquiriesPage() {
  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <Inbox className="w-6 h-6 text-brand-600" />
          Admission Inquiries
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Enquiries submitted on your school website land here instantly — call the lead or convert it into an
          admission application.
        </p>
      </div>
      <EnquiryEmailDelivery />
      <WebsiteInquiriesPanel />
    </div>
  );
}
