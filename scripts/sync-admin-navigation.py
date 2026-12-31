"""Generate static, accessible admin menus from admin-navigation.json; --check verifies drift.

A group's top link opens and closes its submenu in place (admin-wp.js); without JavaScript it opens the
group's first page. "tone" is the icon colour.
Every page also gets the shared WordPress-style shell: admin-core.css (which includes the old admin-wp.css) and admin-wp.js."""
from pathlib import Path
import html
import json
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
PAGES = ['admin-dashboard', 'admin-today', 'admin-orders', 'admin-order', 'admin-operations',
         'admin-inbox', 'product-manager', 'product-links', 'admin-links',
         'stock-analytics', 'admin-staff', 'admin-growth', 'admin-sizes',
         'admin-support-inbox', 'admin-setup', 'admin-profit',
         'admin-customers', 'admin-activity', 'admin-order-new', 'admin-seo', 'admin-reviews', 'admin-community',
         'admin-fraud', 'admin-order-settings', 'admin-tracking-settings', 'admin-audience', 'admin-ads', 'admin-landing-pages', 'admin-shop-landing', 'admin-landing-analytics', 'admin-landing-templates',
         'courier-management', 'admin-reports', 'admin-accounting', 'admin-sms-settings', 'admin-coupons', 'admin-whatsapp-assistant', 'admin-tracking-erp']
GROUPS = json.loads((ROOT / 'admin-navigation.json').read_text())

def navigation(active):
    out = ['<nav class="adm-sidebar-nav" aria-label="Admin menu">']
    for group in GROUPS:
        label = html.escape(group['label'])
        tone = ' style="--nav-tone:' + html.escape(group['tone']) + '"'
        if 'links' not in group:
            current = group['href'] == active
            out.append('<a class="adm-sidebar-item' + (' is-current' if current else '') +
                       '" href="' + group['href'] + '"' + tone + (' aria-current="page"' if current else '') +
                       '>' + group['icon'] + '<span>' + label + '</span></a>')
        else:
            # Links such as page.html#part belong to page.html; the first of them is marked here and
            # admin-wp.js then marks the one that matches the address.
            exact = any(link['href'] == active for link in group['links'])
            chosen = active if exact else next((link['href'] for link in group['links'] if link['href'].split('#')[0] == active), None)
            current = chosen is not None
            first = html.escape(group['links'][0]['href'])
            out.append('<div class="adm-nav-group' + (' has-current' if current else '') + '">'
                       '<a class="adm-sidebar-item adm-nav-top' + (' is-current' if current else '') +
                       '" href="' + first + '"' + tone + ' aria-expanded="' + ('true' if current else 'false') + '">' + group['icon'] + '<span>' + label +
                       '</span></a><div class="adm-nav-children" role="group" aria-label="' + label + '">')
            for link in group['links']:
                selected = link['href'] == chosen
                out.append('<a class="adm-sidebar-item adm-nav-child' + (' is-current' if selected else '') +
                           '" href="' + html.escape(link['href']) + '"' + (' aria-current="page"' if selected else '') +
                           '><span>' + html.escape(link['label']) + '</span></a>')
            out.append('</div></div>')
    return '\n'.join(out + ['</nav>'])

SHELL_CSS = '<link rel="stylesheet" href="admin-core.css?v=1">'  # admin-wp.css now lives inside admin-core.css
SHELL_JS = '<script src="admin-wp.js?v=1" defer></script>'

def with_shell(source):
    """Load the WordPress-style shell last so it wins over older page styles."""
    # Class on <html> from the start, so the page never flashes the old layout before admin-wp.js runs.
    # Only the document's own <html> tag (right after the doctype); page scripts may hold other HTML templates.
    source = re.sub(r'\A(\s*<!DOCTYPE html>\s*)<html(?![^>]*\bclass=)([^>]*)>', r'\1<html class="wp-admin-shell"\2>', source, count=1, flags=re.I)
    if 'admin-core.css' not in source and 'admin-wp.css' not in source:
        source = source.replace('</head>', SHELL_CSS + '\n</head>', 1)
    if 'admin-wp.js' not in source:
        # The last </body> is the page's own; earlier ones can sit inside JS strings.
        head, sep, tail = source.rpartition('</body>')
        source = head + SHELL_JS + '\n' + sep + tail
    return source

def main():
    drift = []
    for page in PAGES:
        path = ROOT / (page + '.html')
        source = path.read_text()
        active = {'admin-order': 'admin-orders', 'admin-tracking-erp': 'admin-tracking-settings'}.get(page, page) + '.html'
        updated, count = re.subn(r'<nav class="adm-sidebar-nav".*?</nav>', lambda _m: navigation(active), source, count=1, flags=re.S)
        if count != 1:
            raise ValueError('Missing admin navigation: ' + page)
        updated = with_shell(updated)
        if updated != source:
            drift.append(page)
            if '--check' not in sys.argv:
                path.write_text(updated)
    if '--check' in sys.argv and drift:
        raise SystemExit('Navigation needs regeneration: ' + ', '.join(drift))
    print('Admin navigation verified across ' + str(len(PAGES)) + ' pages.')

if __name__ == '__main__':
    main()
