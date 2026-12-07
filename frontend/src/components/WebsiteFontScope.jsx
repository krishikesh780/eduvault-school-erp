import React, { useEffect } from 'react';
import { ensureSiteFonts, fontHeadingCss, fontRootStyle, resolveFontChoice, themeHeadingStack } from '../lib/siteFonts';

// Applies the client's typography choice to ANY website theme:
//   all     → headings + body
//   heading → headings only (body keeps the theme font)
//   body    → body only (headings keep the theme font)
// No choice (or "reset to default") renders the theme untouched.
export default function WebsiteFontScope({ website, children }) {
  const choice = resolveFontChoice(website);
  const active = !choice.isDefault;

  useEffect(() => {
    ensureSiteFonts();
  }, []);

  if (!active) return children;

  const rootStyle = fontRootStyle(choice);
  const css = fontHeadingCss(choice, themeHeadingStack(website));

  return (
    <div className="site-font-scope" style={rootStyle}>
      {css ? <style>{css}</style> : null}
      {children}
    </div>
  );
}
