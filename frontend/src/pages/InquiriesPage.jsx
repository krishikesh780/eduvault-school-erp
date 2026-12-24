import React from 'react';
import { Inbox } from 'lucide-react';
import EnquiryEmailDelivery from '../components/EnquiryEmailDelivery';
import WebsiteInquiriesPanel from '../components/WebsiteInquiriesPanel';
import { useAuth } from '../context/AuthContext';
import { siteCopy } from '../lib/siteCategoryCopy';

/** Communication → Inquiries: every enquiry from the public website. */
export default function InquiriesPage() {
  const { school } = useAuth();
  const copy = siteCopy(school?.business_category || 'school');
  const title = copy.edu ? 'Admission Inquiries' : copy.inquiries || 'Leads';
  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <Inbox className="w-6 h-6 text-brand-600" />
          {title}
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          {copy.edu
            ? 'Enquiries submitted on your school website land here instantly — call the lead or convert it into an admission application.'
            : `Enquiries submitted on your website land here instantly — call the lead or follow up on the ${String(copy.admissions || 'enquiry').toLowerCase()}.`}
        </p>
      </div>
      <EnquiryEmailDelivery />
      <WebsiteInquiriesPanel />
    </div>
  );
}
