"""Registrar detection and provider-specific DNS instructions.

The platform can generate the exact records a client must publish, but "add this
CNAME" is useless to a non-technical owner if they do not know *where*. This
module answers two questions for the Domain panel:

  1. who runs the domain's DNS (detected from its live NS delegation), and
  2. what that provider's panel calls each step (apex is `@` at some registrars,
     Cloudflare needs the proxy off, GoDaddy parks `@` by default, ...).

Everything here is read-only name resolution, so it is safe to call from a GET.
"""

from __future__ import annotations

import logging
from typing import Any

import httpx

logger = logging.getLogger("eduvault.dns")

# Order matters: most specific suffix first.
_PROVIDERS: tuple[dict[str, Any], ...] = (
    {
        "id": "hostinger",
        "label": "Hostinger",
        "suffixes": ("dns-parking.com", "hostinger.com"),
        "panel": "https://hpanel.hostinger.com/domain/{domain}/dns",
        "docs": "https://support.hostinger.com/en/articles/1583227-how-to-manage-dns-records-in-hpanel",
        "note": "Hostinger ships a default A record on @ and a CNAME on www — delete both first.",
        "ns_panel": "https://hpanel.hostinger.com/domain/{domain}/nameservers",
        "ns_hint": "hPanel → Domain → Nameservers → Change nameservers → paste both values.",
        "auto": True,
    },
    {
        "id": "cloudflare",
        "label": "Cloudflare",
        "suffixes": ("cloudflare.com",),
        "panel": "https://dash.cloudflare.com/?to=/:account/{domain}/dns/records",
        "docs": "https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/",
        "note": "Set every record to DNS only (grey cloud). An orange-cloud proxy hides the values and blocks verification.",
        "ns_panel": "https://dash.cloudflare.com/?to=/:account/{domain}/dns/settings",
        "ns_hint": "Full setup → replace the assigned Cloudflare pair with ours.",
        "auto": False,
    },
    {
        "id": "godaddy",
        "label": "GoDaddy",
        "suffixes": ("domaincontrol.com",),
        "panel": "https://dcc.godaddy.com/manage/{domain}/dns",
        "docs": "https://www.godaddy.com/help/add-an-a-record-19238",
        "note": "GoDaddy parks @ and www by default — delete the parked A record before adding ours.",
        "ns_panel": "https://dcc.godaddy.com/control/{domain}/nameservers",
        "ns_hint": "My Products → DNS → Nameservers → Change → I'll use my own nameservers.",
        "auto": False,
    },
    {
        "id": "aws",
        "label": "AWS Route 53",
        "suffixes": ("awsdns",),
        "panel": "https://console.aws.amazon.com/route53/v2/hostedzones",
        "docs": "https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/dns-rrs-changes.html",
        "note": "Edit the hosted zone records — a record already on the same name must be deleted first.",
        "ns_panel": "https://console.aws.amazon.com/route53/domains/home",
        "ns_hint": "Route 53 → Registered domains → domain → Name servers → Add/Edit nameservers.",
        "auto": False,
    },
    {
        "id": "namecheap",
        "label": "Namecheap",
        "suffixes": ("registrar-servers.com",),
        "panel": "https://ap.www.namecheap.com/domains/domaincontrolpanel/{domain}/advancedns",
        "docs": "https://www.namecheap.com/support/knowledgebase/article.aspx/434/2237/how-do-i-set-up-host-records-for-a-domain/",
        "note": "Use Advanced DNS, not the default Domain Redirect.",
        "ns_panel": "https://ap.www.namecheap.com/domains/domaincontrolpanel/{domain}/domain",
        "ns_hint": "Domain tab → Nameservers → Custom DNS → paste both values → save.",
        "auto": False,
    },
    {
        "id": "bigrock",
        "label": "BigRock",
        "suffixes": ("bigrock.in", "bigrock.com"),
        "panel": "https://manage.bigrock.in/",
        "docs": "https://help.bigrock.in/",
        "note": "Open DNS Management → Manage DNS. Delete the parked A record on @ and the CNAME on www first.",
        "ns_panel": "https://manage.bigrock.in/",
        "ns_hint": "Manage orders → the domain → Name Servers → use custom name servers.",
        "auto": False,
    },
    {
        "id": "resellerclub",
        "label": "ResellerClub / LogicBoxes",
        "suffixes": ("orderbox-dns.com", "resellerclub.com", "logicboxes.com"),
        "panel": "https://manage.orderbox-dns.com/",
        "docs": "https://manage.resellerclub.com/kb/answer/790",
        "note": "Many .in / .co.in resellers run on this panel. Open DNS Management, delete the parked A/CNAME, then add ours.",
        "ns_panel": "https://manage.orderbox-dns.com/",
        "ns_hint": "Domain Control Panel → Name Servers → replace all four with our pair.",
        "auto": False,
    },
    {
        "id": "porkbun",
        "label": "Porkbun",
        "suffixes": ("porkbun.com",),
        "panel": "https://porkbun.com/account/domainsSpeged/{domain}/dns",
        "docs": "https://kb.porkbun.com/article/68-how-to-edit-dns-records",
        "note": "Porkbun adds default ALIAS/A records — delete the conflicting ones on @ and www.",
        "ns_panel": "https://porkbun.com/account/domainsSpeged/{domain}/nameservers",
        "ns_hint": "Domain Management → Nameservers → edit → paste both values.",
        "auto": False,
    },
    {
        "id": "namecom",
        "label": "Name.com",
        "suffixes": ("name.com", "name-services.com"),
        "panel": "https://www.name.com/account/domain/details/{domain}#dns",
        "docs": "https://www.name.com/support/articles/205188508-Managing-DNS-Records",
        "note": "Use the DNS Records tab, not URL Forwarding — forwarding wins over A records.",
        "ns_panel": "https://www.name.com/account/domain/details/{domain}#nameservers",
        "ns_hint": "Domain details → Nameservers → Use custom nameservers.",
        "auto": False,
    },
    {
        "id": "digitalocean",
        "label": "DigitalOcean",
        "suffixes": ("digitalocean.com",),
        "panel": "https://cloud.digitalocean.com/networking/domains/{domain}",
        "docs": "https://docs.digitalocean.com/products/networking/dns/how-to/manage-records/",
        "note": "A CNAME already on @ has to be deleted before the apex A record can be added.",
        "ns_panel": "https://cloud.digitalocean.com/networking/domains/{domain}",
        "ns_hint": "Networking → Domains → the domain → NS records → use custom nameservers at the registrar too.",
        "auto": False,
    },
    {
        "id": "azure",
        "label": "Azure DNS",
        "suffixes": ("azure-dns.com", "azure-dns.net", "azure-dns.org", "azure-dns.info"),
        "panel": "https://portal.azure.com/#blade/HubsExtension/BrowseResource/resourceType/Microsoft.Network%2FdnsZones",
        "docs": "https://learn.microsoft.com/en-us/azure/dns/dns-operations-recordsets-portal",
        "note": "Open the DNS zone → Record sets. An existing record on the same name must be removed first.",
        "ns_panel": "https://portal.azure.com/#blade/HubsExtension/BrowseResource/resourceType/Microsoft.Network%2FdnsZones",
        "ns_hint": "At the registrar, replace the four Azure NS records with our pair.",
        "auto": False,
    },
    {
        "id": "zoho",
        "label": "Zoho",
        "suffixes": ("zoho.com", "zohodns.com"),
        "panel": "https://dns.zoho.in/domains",
        "docs": "https://www.zoho.com/dns/help/manage-dns/",
        "note": "Zoho DNS is also where Zoho Mail records live — keep the MX rows if you use their email.",
        "ns_panel": "https://dns.zoho.in/domains",
        "ns_hint": "Domain → Nameservers → Custom nameservers.",
        "auto": False,
    },
    {
        "id": "wix",
        "label": "Wix",
        "suffixes": ("wixdns.net",),
        "panel": "https://www.wix.com/account/domains",
        "docs": "https://support.wix.com/en/article/editing-your-dns-records-in-your-wix-account",
        "note": "Wix points @ at its own site — remove that A record before adding the platform's.",
        "ns_panel": "https://www.wix.com/account/domains",
        "ns_hint": "Domains → the domain → Nameservers → Connect to external DNS provider.",
        "auto": False,
    },
    {
        "id": "newfold",
        "label": "Bluehost / HostGator",
        "suffixes": ("bluehost.com", "hostgator.com", "websitewelcome.com"),
        "panel": "https://www.bluehost.com/my-account/domains",
        "docs": "https://www.bluehost.com/help/article/dns-management-add-edit-or-delete-dns-entries",
        "note": "Open the domain's DNS zone and delete the parked A record on @ first.",
        "ns_panel": "https://www.bluehost.com/my-account/domains",
        "ns_hint": "Domains → the domain → Name Servers → Custom.",
        "auto": False,
    },
    {
        "id": "google",
        "label": "Google / Squarespace Domains",
        "suffixes": ("googledomains.com", "squarespacedns.com", "squarespace.com"),
        "panel": "https://domains.squarespace.com/domain-settings/{domain}/dns/dns-settings",
        "docs": "https://support.squarespace.com/hc/en-us/articles/4404184012045",
        "note": "Google Domains accounts moved to Squarespace — use the DNS settings there.",
        "ns_panel": "https://domains.squarespace.com/domain-settings/{domain}/dns/nameservers",
        "ns_hint": "DNS → Nameservers → Use custom nameservers → paste both values.",
        "auto": False,
    },
)

_DEFAULT = {
    "id": "other",
    "label": "",
    "panel": "",
    "docs": "",
    "note": "",
    "ns_panel": "",
    "ns_hint": "",
    "auto": False,
}


def _doh(name: str, rtype: str) -> list[str]:
    """DNS-over-HTTPS lookup (Cloudflare then Google), quote-stripped."""
    types = {"NS": {2}, "TXT": {16}, "A": {1}, "CNAME": {5}}
    name = (name or "").strip().lower().rstrip(".")
    if not name:
        return []
    for url, headers in (
        ("https://cloudflare-dns.com/dns-query", {"accept": "application/dns-json"}),
        ("https://dns.google/resolve", {}),
    ):
        try:
            with httpx.Client(timeout=6.0) as client:
                res = client.get(url, params={"name": name, "type": rtype}, headers=headers)
                if res.status_code != 200:
                    continue
                data = res.json()
                out = [
                    str(a.get("data", "")).strip().strip('"').rstrip(".")
                    for a in (data.get("Answer") or [])
                    if a.get("type") in types.get(rtype, set())
                ]
                if out or data.get("Status") in (0, 3):
                    return [v for v in out if v]
        except Exception:  # noqa: BLE001 - DNS is best-effort
            continue
    return []


def nameservers(domain: str) -> list[str]:
    """Live NS delegation for a domain (empty when unknown)."""
    host = (domain or "").strip().lower().rstrip(".")
    if host.startswith("www."):
        host = host[4:]
    if not host:
        return []
    return [ns.lower() for ns in _doh(host, "NS")]


def detect(servers: list[str]) -> dict[str, Any]:
    """Identify the DNS provider from its nameservers (case-insensitive)."""
    clean = [str(ns or "").strip().lower().rstrip(".") for ns in servers]
    for entry in _PROVIDERS:
        for ns in clean:
            # Substring, not just suffix: AWS publishes `ns-123.awsdns-45.com`,
            # where the provider token sits in the middle of the name.
            if any(suffix in ns for suffix in entry["suffixes"]):
                return {
                    "id": entry["id"],
                    "label": entry["label"],
                    "docs_url": entry["docs"],
                    "note": entry["note"],
                    "auto": bool(entry["auto"]),
                }
    return dict(_DEFAULT)


def _panel_url(provider_id: str, domain: str, key: str = "panel") -> str:
    for entry in _PROVIDERS:
        if entry["id"] == provider_id:
            template = str(entry.get(key) or "")
            return template.format(domain=domain) if domain else ""
    return ""


def detect_for(domain: str) -> dict[str, Any]:
    """Provider record plus the nameservers it was derived from."""
    host = (domain or "").strip().lower().rstrip(".")
    if host.startswith("www."):
        host = host[4:]
    servers = nameservers(host) if host else []
    info = detect(servers) if servers else dict(_DEFAULT)
    provider_id = str(info.get("id") or "")
    info["nameservers"] = servers
    info["panel_url"] = _panel_url(provider_id, host)
    info["ns_panel_url"] = _panel_url(provider_id, host, "ns_panel")
    info["ns_hint"] = info.get("ns_hint") or _ns_hint(provider_id)
    if servers and not info.get("label"):
        info["label"] = ", ".join(s.strip(".") for s in servers[:2])
    return info


def _ns_hint(provider_id: str) -> str:
    for entry in _PROVIDERS:
        if entry["id"] == provider_id:
            return str(entry.get("ns_hint") or "")
    return ""


def ns_steps(provider_id: str, domain: str, pair: list[str]) -> list[str]:
    """The whole job: replace the registrar's nameservers with ours, once."""
    entries = {entry["id"]: entry for entry in _PROVIDERS}
    entry = entries.get(provider_id) or _DEFAULT
    label = str(entry.get("label") or "your domain's DNS provider")
    host = (domain or "").strip().lower() or "your domain"
    hint = str(entry.get("ns_hint") or "")
    values = ", ".join(pair) if pair else "the two nameservers shown"
    steps = [
        f"Sign in to {label} and open {host}.",
        hint or "Open the domain's Nameservers setting.",
        f"Replace the current nameservers with: {values}.",
        "Save. The registrar applies it in minutes; full propagation can take up to 24 hours.",
        "Come back and press Check now — every record after this is managed for you.",
    ]
    if str(entry.get("id") or "") == "cloudflare":
        steps.insert(2, "Cloudflare: use Full setup and delete its assigned pair, not just add ours.")
    return steps


def instructions(provider_id: str, domain: str, site_id: str = "") -> list[str]:
    """Step-by-step plan a non-technical owner can follow, in their panel."""
    entries = {entry["id"]: entry for entry in _PROVIDERS}
    entry = entries.get(provider_id) or _DEFAULT
    label = str(entry.get("label") or "your DNS provider")
    host = (domain or "").strip().lower() or "your domain"
    steps = [
        f"Sign in to {label} and open DNS management for {host}.",
        "Add the TXT ownership record first — copy the value exactly as shown.",
        f"Keep the platform TXT record on @ (hosting-site={site_id}) so hosting can verify the site."
        if site_id
        else "Add the TXT records exactly as shown — the values are checked character for character.",
        "Add the apex A record exactly as shown — some panels want @, others the bare domain.",
        "Add the www CNAME pointing at the target in the table.",
        "Delete any old A or CNAME on the same names that points somewhere else — a name holds only one of each.",
        "Save the zone, then press Check now. Propagation usually takes 5-60 minutes (up to 24 h).",
    ]
    note = str(entry.get("note") or "")
    if note:
        steps.append(note)
    return steps
