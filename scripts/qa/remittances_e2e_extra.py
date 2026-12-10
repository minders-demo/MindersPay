"""
Escenarios E2E complementarios de envíos internacionales (opcional).

Cubre: variante real de Experiment (respuesta interceptada) y $exposure único,
deep link con corredor y monto, regreso a la calculadora, tarjeta rechazada,
transferencia bancaria pendiente → fondos recibidos, historial, catálogo de
productos, KYC en revisión manual → aprobado, cuenta nueva sin beneficiarios
de ejemplo y vencimiento de cotización (TTL QA de 30 s).

Uso: python scripts/qa/remittances_e2e_extra.py [--base http://localhost:3000] [--screens dir]
"""
import argparse, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import remittances_e2e as E  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--base", default="http://localhost:3000")
ap.add_argument("--screens", default=None)
args = ap.parse_args()
base = args.base.rstrip("/")
shots = args.screens
if shots:
    os.makedirs(shots, exist_ok=True)


def shot(page, name):
    if shots:
        page.screenshot(path=os.path.join(shots, name), full_page=True)


with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome") if os.environ.get("USE_CHROME") else p.chromium.launch()
    # --- Experimento: variante real simulada (respuesta de Experiment interceptada)
    ctx = b.new_context(viewport={'width':1366,'height':900})
    ctx.add_init_script(E.MOCK_AMPLITUDE)
    def lab(route):
        url = route.request.url
        if 'lab.amplitude.com' in url:
            route.fulfill(status=200, content_type='application/json', body=json.dumps({"remittance_pricing_transparency":{"key":"treatment","value":"treatment"}}))
        elif route.request.resource_type == 'script':
            route.fulfill(status=200, body='')
        else:
            route.abort()
    ctx.route(E.BLOCKED, lab)
    page = ctx.new_page()
    E.login_existing(page, base)
    page.goto(f"{base}/#/remittance_calculator?corridor=CL_PE&amount=150000")
    page.wait_for_selector('[data-variant]')
    page.wait_for_timeout(500)
    ev = E.events(page)
    v = ev[0]['props']
    E.check(v['corridor']=='CL_PE' and v['entry_point']=='deep_link', f"Deep link con corredor: {v['corridor']} {v['entry_point']}")
    E.check(page.locator('[data-variant=treatment]').count()==1 and v['pricing_variant_source']=='experiment', "Variante desde Experiment = treatment")
    exp = [c for c in E.calls(page) if c['type']=='track' and c['name']=='$exposure']
    E.check(len(exp)==1 and exp[0]['props']=={'flag_key':'remittance_pricing_transparency','variant':'treatment'}, f"$exposure único y correcto: {exp}")
    qg=[e for e in ev if e['name']=='remittance_quote_generated'][0]['props']
    E.check(qg['send_amount']==150000, "Monto del deep link aplicado")
    # Re-render / volver a la calculadora en el mismo intento: sin nueva exposición
    page.click("button:has-text('Continuar')"); page.wait_for_url(re.compile('remittance_beneficiary'))
    page.click("text=Volver a la cotización"); page.wait_for_selector('[data-variant]'); page.wait_for_timeout(400)
    exp = [c for c in E.calls(page) if c['type']=='track' and c['name']=='$exposure']
    E.check(len(exp)==1, "Volver a la calculadora no repite $exposure")
    E.check('remittance_step_back_clicked' in E.names(page), "step_back registrado")
    # Pending (transferencia bancaria) + tarjeta rechazada
    E.set_qa(page, {"paymentScenario":"card_declined"})
    page.click("button:has-text('Continuar')"); page.wait_for_url(re.compile('remittance_beneficiary'))
    page.locator("button[aria-pressed]").first.click(); page.click("button:has-text('Continuar')"); page.wait_for_url(re.compile('remittance_delivery'))
    page.click("button:has-text('Continuar')"); page.wait_for_url(re.compile('remittance_payment'))
    page.click("button:has-text('Tarjeta')"); page.click("button:has-text('Continuar')"); page.wait_for_timeout(300)
    E.check(page.locator('text=Tu tarjeta fue rechazada').count()==1 and 'remittance_payment_validation_failed' in E.names(page), "Tarjeta rechazada (QA)")
    E.check('remittance_payment_method_changed' in E.names(page), "payment_method_changed al elegir tarjeta")
    page.click("button:has-text('Transferencia bancaria')"); page.click("button:has-text('Continuar')"); page.wait_for_url(re.compile('remittance_review'))
    page.click('#remittance-confirm'); page.wait_for_url(re.compile('operation_success'), timeout=8000); page.wait_for_timeout(300)
    E.check(page.locator('text=Envío registrado').count()==1 and 'remittance_pending' in E.names(page) and 'remittance_completed' not in E.names(page), "Transferencia bancaria → pendiente (sin completed)")
    shot(page, '13_pending.png')
    page.click("button:has-text('Ver detalle')"); page.wait_for_timeout(300)
    page.click("button:has-text('Ya hice la transferencia')"); page.wait_for_url(re.compile('operation_success'), timeout=8000); page.wait_for_timeout(300)
    E.check(E.names(page).count('remittance_completed')==1, "Fondos recibidos → completed una vez")
    E.set_qa(page, {})
    # Historial
    page.goto(f"{base}/#/remittance_history"); page.wait_for_timeout(400)
    shot(page, '14_history.png')
    E.check(page.locator("text=Beneficiarios frecuentes").count()==1, "Historial con beneficiarios frecuentes")
    # Productos
    page.goto(f"{base}/#/products"); page.wait_for_timeout(300)
    E.check(page.locator("h3:has-text('Envíos al exterior')").count()==1, "Tarjeta en Productos")
    shot(page, '15_products.png')
    ctx.close()

    # --- Revisión manual de KYC + expiración de cotización
    page = E.new_page(b, base)
    page.goto(f"{base}/?rmt_kyc=manual_review&rmt_quote_ttl=30#/register_phone")
    page.fill("input[aria-label='Indicativo del país']", "+57"); page.fill("input[aria-label='Número de celular']", "3001230000")
    page.click("button:has-text('Continuar')"); page.wait_for_url(re.compile('register_data'))
    ins = page.locator('form input'); [ins.nth(i).fill(v) for i,v in enumerate(['Ana','Ruiz','ana@example.com','999'])]
    page.click("button:has-text('Continuar')"); page.wait_for_url(re.compile('kyc_doc'))
    page.click("button:has-text('Continuar')"); page.wait_for_url(re.compile('kyc_selfie'))
    page.click("button:has-text('Continuar')"); page.wait_for_url(re.compile('kyc_review'))
    page.click("button:has-text('Simular validación')"); page.wait_for_selector('text=Tu verificación quedó en revisión')
    page.click("button:has-text('Continuar')"); page.wait_for_url(re.compile('pin_create'))
    for k in '1234': page.click(f"button:text-is('{k}')")
    page.click("button:has-text('Confirmar PIN')"); page.wait_for_url(re.compile('welcome'))
    page.click("button:has-text('Ir a mi cuenta')"); page.wait_for_url(re.compile('dashboard'))
    before=[c['props']['status'] for c in E.calls(page) if c['type']=='track' and c['name']=='kyc_validation_result']
    page.goto(f"{base}/#/remittance_calculator"); page.wait_for_selector('[data-variant]')
    page.click("button:has-text('Continuar')"); page.wait_for_url(re.compile('remittance_beneficiary'))
    page.wait_for_selector('text=Tu verificación está en revisión')
    shot(page, '16_kyc_gate_manual_review.png')
    page.click("button:has-text('Actualizar estado')"); page.wait_for_timeout(300)
    E.check(page.locator('text=¿A quién le envías?').count()==1, "Revisión manual → aprobado → beneficiario")
    kv=[c for c in E.calls(page) if c['type']=='track' and c['name']=='kyc_validation_result']
    E.check(before+[k['props']['status'] for k in kv]==['manual_review','approved'] and kv[-1]['props']['reason']=='manual_review_approved', f"kyc_validation_result: {before+[k['props']['status'] for k in kv]}")
    E.check(page.locator('text=Beneficiarios frecuentes').count()==0, "Cuenta nueva sin beneficiarios de ejemplo")
    page.click('text=Volver a la cotización'); page.wait_for_selector('[data-variant]')
    page.wait_for_timeout(32000)
    E.check('remittance_quote_expired' in E.names(page), "Cotización vence a los 30 s (QA) → quote_expired")
    rc=[e for e in E.events(page) if e['name']=='remittance_quote_recalculated' and e['props']['recalculation_reason']=='quote_expired']
    E.check(len(rc)==1, "Recotización automática por vencimiento")
    E.assert_no_pii(page)
    E.check(len(E.app_errors(page))==0, f"Consola limpia {E.app_errors(page)[:2]}")
    b.close()
print()
if E.errors:
    print(f"❌ {len(E.errors)} verificaciones fallidas:")
    for e in E.errors:
        print("   -", e)
    sys.exit(1)
print("✅ Todas las verificaciones pasaron.")
