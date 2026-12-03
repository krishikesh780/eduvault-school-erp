import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { apiFetch } from '../api/client';
import GenericThemeView from '../components/themes/GenericThemeView';

// Public, login-free preview of a single theme (used by the Design Portfolio).
// Renders the real theme renderer with the theme's own demo copy.
export default function ThemePreviewPage() {
  const { key } = useParams();
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setPayload(null);
    setError('');
    apiFetch(`/public/theme-samples/${encodeURIComponent(key || '')}`)
      .then((res) => {
        if (alive) setPayload(res);
      })
      .catch((err) => {
        if (alive) setError(err.message || 'Theme not found');
      });
    return () => {
      alive = false;
    };
  }, [key]);

  const [admInquiry, setAdmInquiry] = useState({ name: '', phone: '', message: '' });
  const [contact, setContact] = useState({ name: '', phone: '', email: '', message: '' });
  const [admForm, setAdmForm] = useState({ name: '', phone: '' });

  const w = payload?.website;
  const pal = useMemo(
    () => ({ s600: w?.theme_swatch || '#1e3a8a', s700: w?.theme_swatch || '#1e3a8a', hex: w?.theme_swatch }),
    [w]
  );

  // Category-aware nav: map the theme's own labels onto the rendered section ids.
  const navItems = useMemo(() => {
    const labels = Array.isArray(w?.theme_content?.nav) ? w.theme_content.nav : [];
    if (!labels.length) return undefined;
    const anchorFor = (label) => {
      const l = String(label).toLowerCase();
      if (/home/.test(l)) return '';
      if (/about|process|why|story|vision/.test(l)) return '#about';
      if (/service|course|program|menu|test|treatment|listing|project|package|product/.test(l)) return '#programmes';
      if (/result|rank|topper|placement|work|gallery|portfolio|achievement|case/.test(l)) return '#gallery';
      if (/admission|apply|enrol|demo|visit/.test(l)) return '#admissions';
      if (/faq|pricing|question|plan/.test(l)) return '#faq';
      return '#contact';
    };
    return labels.map((label, i) => ({
      id: i === 0 ? 'home' : `nav-${i}`,
      label: String(label).toUpperCase(),
      to: `${typeof window !== 'undefined' ? window.location.pathname : ''}${anchorFor(label)}`,
    }));
  }, [w]);

  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-white text-sm text-slate-500">
        <p>{error}</p>
        <Link to="/#websites" className="text-[#EE6330] font-semibold">
          Back to Design Portfolio
        </Link>
      </div>
    );
  }

  if (!w) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white text-sm text-slate-400">
        Loading theme preview…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white">
      <div className="fixed bottom-4 left-4 z-50">
        <Link
          to="/#websites"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#1D2B4F] text-white text-[11px] font-semibold shadow-lg hover:opacity-95"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Design Portfolio
        </Link>
      </div>
      <GenericThemeView
        slug=""
        qs=""
        activePage="home"
        w={{
          ...w,
          programs: w.programs || [],
          faqs: w.faqs || [],
        }}
        notices={[]}
        pal={pal}
        waHref=""
        isSample
        admForm={admForm}
        setAdmForm={setAdmForm}
        handleAdmissionSubmit={(e) => e?.preventDefault?.()}
        submittingAdm={false}
        submittedRef={{ current: false }}
        contact={contact}
        setContact={setContact}
        handleContactSubmit={(e) => e?.preventDefault?.()}
        sendingContact={false}
        admInquiry={admInquiry}
        setAdmInquiry={setAdmInquiry}
        handleAdmissionInquirySubmit={(e) => e?.preventDefault?.()}
        sendingAdmInquiry={false}
        mapUrl=""
        navItems={navItems}
        hasAdmissionForm
        hasEnquiryForm={false}
      />
    </div>
  );
}
