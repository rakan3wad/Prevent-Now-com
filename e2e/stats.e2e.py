"""
End-to-end check of recording and the stats dashboard.

Needs `npm run dev` running on port 6001 with the DEV Turso database in .env,
and that database empty. Run:  python3 e2e/stats.e2e.py
Not part of `npm test`: it drives a real browser against a real database.
"""
import os
import re
import sys
import tempfile

import openpyxl
from playwright.sync_api import sync_playwright, expect

BASE = 'http://localhost:6001'
OUT = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()


def env_password():
    with open(os.path.join(os.path.dirname(__file__), '..', '.env')) as f:
        for line in f:
            if line.startswith('ADMIN_PASSWORD='):
                return line.split('=', 1)[1].strip()
    raise SystemExit('ADMIN_PASSWORD missing from .env')


with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome')

    # Device 1: a 55-year-old woman completes the screening.
    one = browser.new_context(accept_downloads=True)
    page = one.new_page()
    page.goto(f'{BASE}/')
    page.goto(f'{BASE}/screening')
    dates = page.locator('select.date-select')
    dates.nth(0).select_option('1971')
    dates.nth(1).select_option(index=3)
    dates.nth(2).select_option(index=4)
    page.select_option('select[name="gender"]', 'أنثى')
    page.fill('input[name="height"]', '160')
    page.fill('input[name="weight"]', '70')
    page.select_option('select[name="smokingStatus"]', 'لا')
    pregnancy = page.locator('select[name="isPregnant"]')
    if pregnancy.count():
        pregnancy.select_option('لا')
    page.get_by_role('button', name='فحص', exact=True).click()
    source = page.locator('a', has_text='المصدر:').first
    expect(source).to_be_visible(timeout=15000)
    with one.expect_page():
        source.click()
    with one.expect_page():
        page.locator('a', has_text='حجز موعد').first.click()
    page.wait_for_timeout(1500)  # let the beacon and the submission land

    # Device 2: only opens the home page.
    two = browser.new_context()
    two.new_page().goto(f'{BASE}/')
    two.pages[0].wait_for_timeout(1500)

    # Dashboard: wrong password first.
    dash = one.new_page()
    dash.goto(f'{BASE}/dashboard-stats')
    dash.fill('#admin-password', 'wrong')
    dash.click('button[type="submit"]')
    expect(dash.get_by_text('كلمة المرور غير صحيحة')).to_be_visible()

    dash.fill('#admin-password', env_password())
    dash.click('button[type="submit"]')
    expect(dash.get_by_text('مسار الزوار')).to_be_visible(timeout=15000)

    def headline(label):
        card = dash.locator('.stats-card', has_text=label).first
        return card.locator('div').first.inner_text()

    assert headline('زوار الموقع') == '٢', headline('زوار الموقع')
    assert headline('كشوفات مكتملة') == '١', headline('كشوفات مكتملة')
    completed_row = dash.locator('tr', has_text='أكملوا الكشف').locator('td').nth(1).inner_text()
    assert completed_row == '١', completed_row
    assert dash.locator('tr', has_text='بدأوا الكشف').locator('td').nth(1).inner_text() == '١'
    print('dashboard numbers ok')

    # Excel.
    with dash.expect_download() as download:
        dash.get_by_role('button', name='Excel').click()
    xlsx = os.path.join(OUT, 'stats.xlsx')
    download.value.save_as(xlsx)
    wb = openpyxl.load_workbook(xlsx)
    ws = wb['Submissions']
    rows = list(ws.iter_rows(values_only=True))
    assert len(rows) == 2, f'expected header + 1 row, got {len(rows)}'
    header, row = rows
    assert len(header) == 16 + 78, len(header)
    assert row[header.index('Gender')] == 'Female'
    assert row[header.index('Age')] in (54, 55)
    assert 'Yes' in row[16:]
    assert row[header.index('Book appointment clicked')], 'book click not on the row'
    assert not any(isinstance(v, str) and any('\u0600' <= ch <= '\u06ff' for ch in v) for r in rows for v in r), 'Arabic left in Excel'
    assert not ws.sheet_view.rightToLeft
    assert 'Summary' in wb.sheetnames
    print('excel ok:', row[16:].count('Yes'), 'screenings shown')

    # PDF.
    dash.emulate_media(media='print')
    dash.screenshot(path=os.path.join(OUT, 'print.png'), full_page=True)
    assert not dash.get_by_role('button', name='Excel').is_visible(), 'buttons must be hidden in print'
    dash.pdf(path=os.path.join(OUT, 'report.pdf'), format='A4', print_background=True)
    print('pdf ok:', OUT)

    browser.close()
