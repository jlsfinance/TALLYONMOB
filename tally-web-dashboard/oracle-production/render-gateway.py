#!/usr/bin/env python3
"""Render the private Oracle gateway using only its public anonymous client key."""
import base64
import json
import re
import sys
from pathlib import Path

def render(template, anon):
    if not re.fullmatch(r'[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', anon):
        raise ValueError("Invalid public client configuration")
    payload = json.loads(base64.urlsafe_b64decode(anon.split('.')[1] + '==='))
    if payload.get('role') != 'anon' or template.count('__PROD_PUBLIC_ANON__') != 2:
        raise ValueError("Expected the Oracle anonymous client and both gateway markers")
    return template.replace('__PROD_PUBLIC_ANON__', anon)

if __name__ == '__main__':
    source = Path(__file__).with_name('production.nginx.conf')
    root = Path.home() / 'syncora-prod-jan2'
    config = dict(l.split('=', 1) for l in (root / '.env').read_text().splitlines() if '=' in l)
    result = render(source.read_text(), config['ANON_KEY'])
    with Path(sys.argv[1]).open('x') as out:
        out.write(result)
