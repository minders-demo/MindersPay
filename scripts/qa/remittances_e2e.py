"""
Minders Pay · Envíos internacionales — prueba end-to-end en navegador (opcional)
================================================================================

Recorre el journey con Playwright contra el servidor de desarrollo SIN enviar
datos a Amplitude ni a Braze: bloquea sus scripts y endpoints y reemplaza
`window.amplitude` por un doble que registra cada llamada. Así se validan los
payloads localmente (orden, propiedades requeridas, ausencia de PII y de
duplicados).

Requisitos (no son dependencias del proyecto):
    pip install playwright && python -m playwright install chromium
    npm run dev   # en otra terminal (http://localhost:3000)

Uso:
    python scripts/qa/remittances_e2e.py [--base http://localhost:3000] [--screens out_dir]

Escenarios cubiertos:
    1. Cliente existente: envío exitoso CL→CO con beneficiario guardado (desktop).
    2. Idempotencia: recarga en procesamiento y en éxito, doble clic en confirmar.
    3. Fallo de procesamiento + reintento exitoso (QA fail_once).
    4. Abandono explícito (cancelar) y "continuar más tarde" + retomar.
    5. Segunda remesa (repetir envío) → is_first_remittance=false, sequence=2.
    6. Usuario nuevo sin sesión: cotización pública → registro → KYC con selfie
       borrosa → reintento → retoma el envío → beneficiario nuevo (mobile).
    7. Transferencia nacional y dashboard sin regresiones.
"""

import argparse
import json
import os
import re
import sys

from playwright.sync_api import sync_playwright, Page

MOCK_AMPLITUDE = r"""
(() => {
  const calls = [];
  window.__ampCalls = calls;
  let userId; const deviceId = 'qa-device-1';
  class Identify {
    constructor() { this.ops = []; }
    set(k, v) { this.ops.push(['set', k, v]); return this; }
    setOnce(k, v) { this.ops.push(['setOnce', k, v]); return this; }
    add(k, v) { this.ops.push(['add', k, v]); return this; }
  }
  const promise = () => ({ promise: Promise.resolve({ code: 200 }) });
  window.amplitude = {
    Identify,
    init: () => promise(), add: () => promise(),
    track: (name, props) => { calls.push({ type: 'track', name, props: JSON.parse(JSON.stringify(props || {})) }); return promise(); },
    identify: (id) => { calls.push({ type: 'identify', ops: id.ops }); return promise(); },
    setUserId: (id) => { userId = id; calls.push({ type: 'setUserId', id }); },
    reset: () => { userId = undefined; },
    getSessionId: () => 1700000000000, getUserId: () => userId, getDeviceId: () => deviceId,
  };
})();
"""

BLOCKED = re.compile(r"(cdn\.amplitude\.com|api2?\.amplitude\.com|api\.lab\.amplitude\.com|flag\.lab\.amplitude\.com|braze\.com|picsum\.photos|generativelanguage)")

PII_PATTERNS = [re.compile(p) for p in [r"Camila", r"Torres", r"Valentina", r"Gomez", r"\d{9,}"]]
ALLOWED_LONG_NUMBER_KEYS = {"session_id"}

errors: list[str] = []


def check(cond: bool, msg: str) -> None:
    status = "OK " if cond else "FAIL"
    print(f"  [{status}] {msg}")
    if not cond:
        errors.append(msg)


def new_page(browser, base: str, mobile=False) -> Page:
    ctx = browser.new_context(viewport={"width": 390, "height": 844} if mobile else {"width": 1366, "height": 900}, is_mobile=mobile)
    ctx.add_init_script(MOCK_AMPLITUDE)
    ctx.route(BLOCKED, lambda route: route.fulfill(status=200, body="") if route.request.resource_type == "script" else route.abort())
    page = ctx.new_page()
    page.console_errors = []  # type: ignore[attr-defined]
    page.on("console", lambda m: page.console_errors.append(m.text) if m.type == "error" else None)  # type: ignore[attr-defined]
    page.on("pageerror", lambda e: page.console_errors.append(str(e)))  # type: ignore[attr-defined]
    return page


def calls(page: Page) -> list:
    return page.evaluate("window.__ampCalls || []")


def events(page: Page, prefix="remittance_", since=0) -> list:
    return [c for c in calls(page)[since:] if c["type"] == "track" and c["name"].startswith(prefix)]


def names(page: Page, prefix="remittance_", since=0) -> list:
    return [e["name"] for e in events(page, prefix, since)]


# Errores de red esperables: la prueba bloquea Amplitude/Braze/Experiment a propósito.
NETWORK_NOISE = ("Failed to load resource", "Failed to fetch", "ERR_FAILED", "Error loading feature variants",
                 # Preexistente: Quick Transfer registra un console.error cuando Experiment no responde.
                 "Amplitude NO devolvió")


def app_errors(page: Page) -> list:
    return [e for e in page.console_errors if not any(n in e for n in NETWORK_NOISE)]  # type: ignore[attr-defined]


def login_existing(page: Page, base: str, phone="+573001112233") -> None:
    page.goto(f"{base}/#/login")
    page.fill("input[placeholder='Ej: +57 300 456 7890']", phone)
    page.click("button:has-text('Iniciar sesión')")
    page.wait_for_url(re.compile(r"#/dashboard"))


def set_qa(page: Page, cfg: dict) -> None:
    page.evaluate("(c) => localStorage.setItem('minders_rmt_qa', JSON.stringify(c))", cfg)


def assert_no_pii(page: Page) -> None:
    for c in calls(page):
        if c["type"] != "track":
            continue
        for k, v in (c.get("props") or {}).items():
            if k in ALLOWED_LONG_NUMBER_KEYS or not isinstance(v, str):
                continue
            for p in PII_PATTERNS:
                if p.search(v) and not k.endswith("_id"):
                    errors.append(f"PII en {c['name']}.{k}={v}")


def complete_from_calculator(page: Page, screens: str | None = None, tag="") -> None:
    page.click("button:has-text('Continuar')")
    page.wait_for_url(re.compile(r"remittance_beneficiary"))
    if screens:
        page.screenshot(path=os.path.join(screens, f"{tag}03_beneficiary.png"), full_page=True)
    page.locator("button[aria-pressed]").first.click()
    page.click("button:has-text('Continuar')")
    page.wait_for_url(re.compile(r"remittance_delivery"))
    if screens:
        page.screenshot(path=os.path.join(screens, f"{tag}04_delivery.png"), full_page=True)
    page.click("button:has-text('Continuar')")
    page.wait_for_url(re.compile(r"remittance_payment"))
    if screens:
        page.screenshot(path=os.path.join(screens, f"{tag}05_payment.png"), full_page=True)
    page.click("button:has-text('Continuar')")
    page.wait_for_url(re.compile(r"remittance_review"))
    if screens:
        page.screenshot(path=os.path.join(screens, f"{tag}06_review.png"), full_page=True)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://localhost:3000")
    parser.add_argument("--screens", default=None)
    args = parser.parse_args()
    base = args.base.rstrip("/")
    if args.screens:
        os.makedirs(args.screens, exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome") if os.environ.get("USE_CHROME") else p.chromium.launch()

        # ── 1. Cliente existente: envío exitoso ─────────────────────────────
        print("1. Cliente existente · envío exitoso (desktop)")
        page = new_page(browser, base)
        login_existing(page, base)
        if args.screens:
            page.screenshot(path=os.path.join(args.screens, "00_dashboard.png"), full_page=True)
        check(page.locator("text=Enviar al exterior").count() >= 1, "Dashboard muestra la acción rápida 'Enviar al exterior'")
        check(page.locator("button:has-text('Transferir')").count() == 1, "El botón 'Transferir' sigue presente")
        balance_before = page.locator("h1").first.inner_text()
        page.get_by_text("Enviar al exterior", exact=True).locator("xpath=preceding-sibling::button").click()
        page.wait_for_url(re.compile(r"remittance_calculator"))
        page.wait_for_selector("[data-variant]")
        if args.screens:
            page.screenshot(path=os.path.join(args.screens, "01_calculator_control.png"), full_page=True)
        ev = names(page)
        check(ev[:2] == ["remittance_calculator_viewed", "remittance_quote_generated"], f"Orden inicial: {ev[:2]}")
        viewed = events(page)[0]["props"]
        check(viewed.get("entry_point") == "dashboard_quick_action", "entry_point = dashboard_quick_action")
        check(viewed.get("pricing_variant_source") == "fallback", "Sin Experiment disponible → variante fallback")
        check(not any(c["type"] == "track" and c["name"] == "$exposure" for c in calls(page)), "Fallback no registra $exposure")
        flow_id = viewed["remittance_flow_id"]

        # Cambio de monto con debounce: escribir varias teclas = 1 evento
        page.fill("#rmt-amount", "")
        page.type("#rmt-amount", "150000", delay=40)
        page.wait_for_timeout(1200)
        check(names(page).count("remittance_amount_changed") == 1, "Escribir el monto genera 1 solo amount_changed (debounce)")
        check(names(page).count("remittance_quote_recalculated") == 1, "Recalculo tras cambio de monto")
        # Límite
        page.fill("#rmt-amount", "5000")
        page.locator("#rmt-amount").blur()
        page.wait_for_timeout(300)
        check("remittance_limit_error_shown" in names(page), "Monto bajo el mínimo → limit_error_shown")
        page.fill("#rmt-amount", "100000")
        page.locator("#rmt-amount").blur()
        page.wait_for_timeout(300)
        # Detalles
        page.click("text=Ver detalle de comisiones")
        page.click("text=Ver opciones de entrega")
        page.select_option("#rmt-destination", "PE")
        page.wait_for_timeout(200)
        page.select_option("#rmt-destination", "CO")
        page.wait_for_timeout(200)
        check(names(page).count("remittance_corridor_changed") == 2, "2 cambios de corredor")
        page.click("button:has-text('Aplicar')")  # primer envío sin comisión (cliente sin remesas)
        page.wait_for_timeout(200)
        check("remittance_incentive_applied" in names(page), "Incentivo de primer envío aplicado")

        complete_from_calculator(page, args.screens)
        # Doble clic en confirmar
        page.locator("#remittance-confirm").dblclick()
        page.wait_for_url(re.compile(r"remittance_processing"))
        if args.screens:
            page.screenshot(path=os.path.join(args.screens, "07_processing.png"), full_page=True)
        page.wait_for_url(re.compile(r"operation_success"), timeout=8000)
        page.wait_for_timeout(300)
        if args.screens:
            page.screenshot(path=os.path.join(args.screens, "08_success.png"), full_page=True)
        ev = names(page)
        check(ev.count("remittance_confirmed") == 1, "Doble clic: 1 solo remittance_confirmed")
        check(ev.count("remittance_completed") == 1, "remittance_completed una vez")
        flow_ids = {e["props"].get("remittance_flow_id") for e in events(page)}
        check(flow_ids == {flow_id}, f"remittance_flow_id estable en todo el intento ({len(flow_ids)} valor/es)")
        completed = [e for e in events(page) if e["name"] == "remittance_completed"][0]["props"]
        check(completed.get("is_first_remittance") is True and completed.get("remittance_sequence") == 1, "Primera remesa: is_first_remittance=true, sequence=1")
        check(completed.get("value_stage") == "realized", "value_stage = realized en completed")
        check(completed.get("incentive_applied") is True and completed.get("incentive_cost_usd", 0) > 0, "Costo del incentivo informado")
        check(completed.get("gross_revenue_usd", 0) > 0 and completed["net_revenue_usd"] < completed["gross_revenue_usd"], "Revenue neto < bruto")
        identifies = [c for c in calls(page) if c["type"] == "identify" and any(op[1] == "lifetime_remittance_count" for op in c["ops"])]
        check(len(identifies) == 1, "Identify de lifecycle una sola vez tras completar")
        # Orden del funnel
        order = ["remittance_started", "remittance_beneficiary_completed", "remittance_delivery_method_selected", "remittance_payment_method_selected", "remittance_review_viewed", "remittance_confirmed", "remittance_processing_started", "remittance_completed"]
        idx = [ev.index(n) if n in ev else -1 for n in order]
        check(all(i >= 0 for i in idx) and idx == sorted(idx), "Orden del funnel principal correcto")

        # Recarga en éxito: no duplica
        page.reload()
        page.wait_for_timeout(1500)
        page.goto(f"{base}/#/remittance_processing")
        page.wait_for_timeout(1200)
        check(names(page).count("remittance_completed") == 0, "Recargar / volver a procesamiento no reenvía completed (nueva página, sin eventos)")
        # Saldo y movimientos
        page.goto(f"{base}/#/dashboard")
        page.wait_for_timeout(500)
        balance_after = page.locator("h1").first.inner_text()
        check(balance_before != balance_after, f"Saldo debitado en USD ({balance_before} → {balance_after})")
        page.reload()
        page.wait_for_timeout(800)
        check(page.locator("h1").first.inner_text() == balance_after, "El débito persiste y no se duplica al recargar")
        page.goto(f"{base}/#/movements")
        page.wait_for_timeout(400)
        check(page.locator("text=Envío al exterior").count() == 1, "La remesa aparece una vez en Movimientos")
        if args.screens:
            page.screenshot(path=os.path.join(args.screens, "09_movements.png"), full_page=True)
        page.locator("text=Envío al exterior").first.click()
        page.wait_for_timeout(400)
        if args.screens:
            page.screenshot(path=os.path.join(args.screens, "10_detail.png"), full_page=True)
        check(page.locator("text=N° de operación").count() == 1, "Detalle de la remesa disponible")
        assert_no_pii(page)
        check(len(app_errors(page)) == 0, f"Sin errores nuevos en consola {app_errors(page)[:2]}")

        # ── 5. Segunda remesa: repetir ──────────────────────────────────────
        print("5. Segunda remesa (repetir envío)")
        page.click("button:has-text('Repetir envío')")
        page.wait_for_url(re.compile(r"remittance_calculator"))
        page.wait_for_selector("[data-variant]")
        page.wait_for_timeout(300)
        rep = [e for e in events(page) if e["name"] == "remittance_repeat_selected"]
        check(len(rep) == 1, "remittance_repeat_selected registrado")
        new_flow = rep[0]["props"]["remittance_flow_id"] if rep else None
        check(new_flow and new_flow != flow_id, "Repetir crea un remittance_flow_id nuevo")
        qg = [e for e in events(page) if e["name"] == "remittance_quote_generated"]
        check(len(qg) == 1 and qg[0]["props"]["quote_id"] != completed["quote_id"], "Repetir genera una cotización nueva")
        complete_from_calculator(page)
        page.click("#remittance-confirm")
        page.wait_for_url(re.compile(r"operation_success"), timeout=8000)
        page.wait_for_timeout(300)
        second = [e for e in events(page) if e["name"] == "remittance_completed"]
        check(len(second) == 1 and second[0]["props"]["is_first_remittance"] is False and second[0]["props"]["remittance_sequence"] == 2, "Segunda remesa: is_first_remittance=false, sequence=2")
        check(second and second[0]["props"]["remittance_id"] != completed["remittance_id"], "remittance_id nuevo")

        # ── 3. Fallo + reintento ────────────────────────────────────────────
        print("3. Fallo de procesamiento + reintento")
        set_qa(page, {"processingScenario": "fail_once"})
        mark = len(calls(page))
        page.goto(f"{base}/#/remittance_calculator")
        page.wait_for_selector("[data-variant]")
        complete_from_calculator(page)
        page.click("#remittance-confirm")
        page.wait_for_selector("text=No pudimos completar tu envío", timeout=8000)
        if args.screens:
            page.screenshot(path=os.path.join(args.screens, "11_failed.png"), full_page=True)
        check(names(page, since=mark).count("remittance_failed") == 1, "remittance_failed registrado")
        page.click("button:has-text('Reintentar')")
        page.wait_for_url(re.compile(r"operation_success"), timeout=8000)
        page.wait_for_timeout(300)
        ev = names(page, since=mark)
        check("remittance_step_retried" in ev and ev.count("remittance_confirmed") == 2 and ev.count("remittance_completed") == 1, "Reintento: step_retried + 2 confirmed + 1 completed")
        failed_ids = {e["props"]["remittance_id"] for e in events(page, since=mark) if e["name"] in ("remittance_failed", "remittance_completed")}
        check(len(failed_ids) == 2, "El reintento usa otro remittance_id en el mismo flujo")
        set_qa(page, {})

        # ── 4. Abandono explícito y continuar más tarde ─────────────────────
        print("4. Cancelar y continuar más tarde")
        mark = len(calls(page))
        page.goto(f"{base}/#/remittance_calculator")
        page.wait_for_selector("[data-variant]")
        page.click("button:has-text('Continuar')")
        page.wait_for_url(re.compile(r"remittance_beneficiary"))
        page.click("button:has-text('Continuar más tarde')")
        page.wait_for_url(re.compile(r"dashboard"))
        check("remittance_continue_later_clicked" in names(page, since=mark), "continue_later registrado")
        page.goto(f"{base}/#/remittance_calculator")
        page.wait_for_selector("text=Tienes un envío sin terminar")
        page.click("button:has-text('Retomar envío')")
        page.wait_for_url(re.compile(r"remittance_beneficiary"))
        check("remittance_resumed" in names(page, since=mark), "remittance_resumed registrado")
        page.click("button:has-text('Cancelar envío')")
        page.click("button:has-text('Sí, cancelar')")
        page.wait_for_url(re.compile(r"dashboard"))
        cancelled = [e for e in events(page, since=mark) if e["name"] == "remittance_cancelled"]
        check(len(cancelled) == 1 and cancelled[0]["props"]["abandonment_step"] == "beneficiary" and cancelled[0]["props"]["cancel_reason"] == "user_cancelled", "remittance_cancelled con abandonment_step")

        # ── 7. Transferencia nacional sin regresiones ───────────────────────
        print("7. Transferencia nacional (regresión)")
        page.goto(f"{base}/#/transfer")
        page.wait_for_timeout(300)
        page.fill("input[type=number]", "25")
        page.click("text=Mamá.")
        page.click("button:has-text('Continuar')")
        page.wait_for_url(re.compile(r"transfer_confirm"))
        page.click("button:has-text('Confirmar y enviar')")
        page.wait_for_url(re.compile(r"operation_success"))
        tnames = [c["name"] for c in calls(page) if c["type"] == "track" and c["name"].startswith(("transfer_", "first_transaction"))]
        check(tnames[-3:] == ["transfer_recipient_filled", "transfer_confirmed", "first_transaction_completed"], f"Eventos de transferencia sin cambios: {tnames[-3:]}")
        check(page.locator("text=¡Operación Exitosa!").count() == 1, "Pantalla de éxito existente intacta")

        # Menú lateral → Envíos al exterior
        mark = len(calls(page))
        page.goto(f"{base}/#/dashboard")
        page.wait_for_timeout(300)
        page.locator("aside button:has-text('Envíos al exterior')").click()
        page.wait_for_url(re.compile(r"remittance_calculator"))
        page.wait_for_selector("[data-variant]")
        page.wait_for_timeout(300)
        sv = [e for e in events(page, since=mark) if e["name"] == "remittance_calculator_viewed"]
        check(len(sv) == 1 and sv[0]["props"]["entry_point"] == "sidebar", "Menú lateral abre la calculadora (entry_point = sidebar)")
        active = page.locator("aside button:has-text('Envíos al exterior')").get_attribute("class") or ""
        mover = page.locator("aside button:has-text('Mover dinero')").get_attribute("class") or ""
        check("text-brand-orange" in active and "text-brand-orange" not in mover, "'Envíos al exterior' activo y 'Mover dinero' no")
        if args.screens:
            page.screenshot(path=os.path.join(args.screens, "17_sidebar.png"))

        # QA panel visible
        page.goto(f"{base}/#/integration_console")
        page.wait_for_timeout(400)
        check(page.locator("#remittance-qa-panel").count() == 1, "Panel QA en la Integration Console")
        if args.screens:
            page.locator("#remittance-qa-panel").screenshot(path=os.path.join(args.screens, "12_qa_panel.png"))
        assert_no_pii(page)
        page.context.close()

        # ── 6. Usuario nuevo (mobile): cotización pública → registro → KYC ─
        print("6. Usuario nuevo · cotización pública → registro → KYC con error → envío (mobile)")
        page = new_page(browser, base, mobile=True)
        page.goto(f"{base}/?rmt_kyc=selfie_blurry&rmt_variant=treatment#/remittance_calculator")
        page.wait_for_selector("[data-variant=treatment]")
        if args.screens:
            page.screenshot(path=os.path.join(args.screens, "m01_public_calculator_treatment.png"), full_page=True)
        v = events(page)[0]["props"]
        check(v.get("customer_type") == "anonymous" and v.get("entry_point") == "public_link", "Cotización pública: anonymous + public_link")
        check(v.get("pricing_variant_source") == "qa_override", "Variante forzada por QA marcada qa_override")
        check(not any(c["type"] == "track" and c["name"] == "$exposure" for c in calls(page)), "QA override no registra $exposure")
        anon_flow = v["remittance_flow_id"]
        page.click("button:has-text('Continuar')")
        page.wait_for_selector("text=Crea tu cuenta para enviar")
        page.click("button:has-text('Crear cuenta')")
        page.wait_for_url(re.compile(r"register_phone"))
        page.fill("input[aria-label='Indicativo del país']", "+57")
        page.fill("input[aria-label='Número de celular']", "3009998877")
        page.click("button:has-text('Continuar')")
        page.wait_for_url(re.compile(r"register_data"))
        inputs = page.locator("form input")
        inputs.nth(0).fill("Valentina")
        inputs.nth(1).fill("Gomez")
        inputs.nth(2).fill("valentina@example.com")
        inputs.nth(3).fill("12345678")
        page.click("button:has-text('Continuar')")
        page.wait_for_url(re.compile(r"kyc_doc"))
        page.click("button:has-text('Continuar')")
        page.wait_for_url(re.compile(r"kyc_selfie"))
        page.click("button:has-text('Continuar')")
        page.wait_for_selector("text=Tu selfie salió borrosa")
        if args.screens:
            page.screenshot(path=os.path.join(args.screens, "m02_kyc_selfie_error.png"), full_page=True)
        page.click("button:has-text('Ayuda')")
        page.click("button:has-text('Tomar la selfie otra vez')")
        page.click("button:has-text('Continuar')")
        page.wait_for_url(re.compile(r"kyc_review"))
        page.click("button:has-text('Simular validación')")
        page.wait_for_url(re.compile(r"pin_create"))
        kyc = [c for c in calls(page) if c["type"] == "track" and c["name"].startswith("kyc_")]
        kn = [c["name"] for c in kyc]
        check("kyc_error_shown" in kn and "kyc_help_opened" in kn, "KYC: error de selfie + ayuda")
        selfie_up = [c for c in kyc if c["name"] == "kyc_selfie_uploaded"]
        check(selfie_up and selfie_up[-1]["props"]["retry_count"] == 1, "Reintento de selfie con retry_count=1")
        for k in "1234":
            page.click(f"button:text-is('{k}')")
        page.click("button:has-text('Confirmar PIN')")
        page.wait_for_url(re.compile(r"welcome"))
        page.click("button:has-text('Ir a mi cuenta')")
        page.wait_for_url(re.compile(r"remittance_beneficiary"))
        check(True, "Después del registro se retoma el envío (beneficiario)")
        # Beneficiario nuevo con validación
        page.fill("#ben-first", "Camila")
        page.fill("#ben-last", "Torres")
        page.select_option("#ben-rel", "family")
        page.select_option("#ben-inst", index=1)
        page.select_option("#ben-type", index=1)
        page.fill("#ben-acc", "12")
        page.locator("#ben-acc").blur()
        page.wait_for_timeout(200)
        check("remittance_beneficiary_validation_failed" in names(page), "Validación de cuenta fallida registrada")
        page.select_option("#ben-inst", index=2)
        check("remittance_bank_changed" in names(page), "Cambio de banco registrado")
        page.fill("#ben-acc", "1234567890")
        if args.screens:
            page.screenshot(path=os.path.join(args.screens, "m03_new_beneficiary.png"), full_page=True)
        page.click("form button[type=submit]")
        page.wait_for_url(re.compile(r"remittance_delivery"))
        page.click("button:has-text('Continuar')")
        page.wait_for_url(re.compile(r"remittance_payment"))
        page.click("button:has-text('Continuar')")
        page.wait_for_url(re.compile(r"remittance_review"))
        if args.screens:
            page.screenshot(path=os.path.join(args.screens, "m04_review.png"), full_page=True)
        page.click("#remittance-confirm")
        page.wait_for_url(re.compile(r"operation_success"), timeout=8000)
        page.wait_for_timeout(300)
        if args.screens:
            page.screenshot(path=os.path.join(args.screens, "m05_success.png"), full_page=True)
        ev = events(page)
        flows = {e["props"]["remittance_flow_id"] for e in ev}
        check(flows == {anon_flow}, "El intento conserva su flow_id a través del registro y el KYC")
        done = [e for e in ev if e["name"] == "remittance_completed"]
        check(len(done) == 1 and done[0]["props"]["customer_type"] == "new_account" and done[0]["props"]["beneficiary_type"] == "new_beneficiary", "Completed: new_account + new_beneficiary")
        check(done and done[0]["props"]["device_type"] == "mobile", "device_type = mobile")
        assert_no_pii(page)
        check(len(app_errors(page)) == 0, f"Sin errores nuevos en consola (mobile) {app_errors(page)[:2]}")
        page.context.close()
        browser.close()

    print()
    if errors:
        print(f"❌ {len(errors)} verificaciones fallidas:")
        for e in errors:
            print("   -", e)
        return 1
    print("✅ Todas las verificaciones pasaron.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
