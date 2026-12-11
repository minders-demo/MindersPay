/**
 * Metadatos de documentación del tracking plan consolidado de Minders Pay.
 * Las propiedades requeridas/opcionales de remesas NO se repiten aquí: salen de
 * src/remittances/trackingPlan.ts (fuente única que también usa la app).
 */

export interface EventDoc {
  display: string;
  category: string;
  description: string;
  trigger: string;
  screen: string;
  question: string;
  useCases: string[];
  dedupe: string;
  source: string;
  privacy: string;
  status?: 'active' | 'candidate_inactive';
  braze?: boolean;
}

const WEB = 'Cliente web (Tracking Layer `safeTrack`)';
const NO_PII = 'Sin PII: solo ids técnicos, códigos y valores controlados.';
const MONEY = 'Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.';

export const REMITTANCE_EVENT_DOCS: Record<string, EventDoc> = {
  remittance_calculator_viewed: {
    display: 'Remittance Calculator Viewed', category: 'Remesas · Funnel', description: 'El usuario ve la calculadora de envíos al exterior.',
    trigger: 'Al montar la calculadora, después de resolver la variante de pricing (máx. 3 s).', screen: 'remittance_calculator',
    question: '¿Cuántos usuarios llegan a cotizar y desde qué punto de entrada?', useCases: ['Funnel de calculadora', 'Product Adoption', 'Experimentation (denominador)'],
    dedupe: 'Ventana de 1 s por flow_id (re-render / StrictMode). Un regreso a la calculadora vuelve a contar como vista.', source: WEB, privacy: NO_PII,
  },
  remittance_quote_generated: {
    display: 'Remittance Quote Generated', category: 'Remesas · Funnel', description: 'Primera cotización válida del intento.',
    trigger: 'Primera cotización válida calculada en el intento (monto por defecto o ingresado).', screen: 'remittance_calculator',
    question: '¿Cuántos intentos obtienen un precio válido?', useCases: ['Funnel de calculadora', 'Pricing Analysis'], dedupe: 'Una vez por intento (flag quoteGenerated) y por quote_id.', source: WEB, privacy: MONEY,
  },
  remittance_started: {
    display: 'Remittance Started', category: 'Remesas · Funnel', description: 'El usuario decide continuar con el envío.',
    trigger: 'Clic en "Continuar" de la calculadora la primera vez del intento (también sin sesión).', screen: 'remittance_calculator',
    question: '¿Qué proporción de cotizaciones se convierte en intención de envío?', useCases: ['Funnel de calculadora', 'Conversion Drivers', 'Braze: recuperación de abandono'],
    dedupe: 'Una vez por intento (flag started).', source: WEB, privacy: MONEY, braze: true,
  },
  remittance_beneficiary_completed: {
    display: 'Remittance Beneficiary Completed', category: 'Remesas · Funnel', description: 'Beneficiario válido confirmado.',
    trigger: 'Continuar con un beneficiario guardado seleccionado o enviar el formulario de beneficiario nuevo sin errores.', screen: 'remittance_beneficiary',
    question: '¿Cuánta fricción genera el paso de beneficiario (nuevo vs. guardado)?', useCases: ['Funnel', 'Conversion Drivers'], dedupe: 'Ventana de 1 s.', source: WEB, privacy: 'Solo beneficiary_type; nunca nombre ni cuenta.',
  },
  remittance_delivery_method_selected: {
    display: 'Remittance Delivery Method Selected', category: 'Remesas · Funnel', description: 'Método de entrega confirmado.',
    trigger: 'Clic en "Continuar" del paso de entrega.', screen: 'remittance_delivery', question: '¿Qué métodos de entrega prefieren por corredor?', useCases: ['Funnel', 'Revenue Analysis'], dedupe: 'Ventana de 1 s.', source: WEB, privacy: NO_PII,
  },
  remittance_payment_method_selected: {
    display: 'Remittance Payment Method Selected', category: 'Remesas · Funnel', description: 'Método de pago confirmado (pasó la validación).',
    trigger: 'Clic en "Continuar" del paso de pago sin saldo insuficiente ni rechazo.', screen: 'remittance_payment', question: '¿Con qué método pagan y cuánto cuesta cada uno?', useCases: ['Funnel', 'Revenue Analysis'], dedupe: 'Ventana de 1 s.', source: WEB, privacy: MONEY,
  },
  remittance_review_viewed: {
    display: 'Remittance Review Viewed', category: 'Remesas · Funnel', description: 'Resumen de confirmación visible.',
    trigger: 'Al montar la confirmación (tras renovar la cotización si venció).', screen: 'remittance_review', question: '¿Cuántos llegan a ver el total final?', useCases: ['Funnel', 'Session Replay'], dedupe: 'Ventana de 1 s; cada regreso a la confirmación cuenta.', source: WEB, privacy: MONEY,
  },
  remittance_confirmed: {
    display: 'Remittance Confirmed', category: 'Remesas · Funnel', description: 'El usuario confirmó la operación; se crea remittance_id.',
    trigger: 'Clic en "Confirmar y enviar" (o "Reintentar" tras un fallo).', screen: 'remittance_review', question: '¿Cuántos confirman y con qué valores confirmados?', useCases: ['Funnel', 'Experimentation', 'Revenue (confirmado)'],
    dedupe: 'Clave persistente confirmed:<remittance_id> + idempotencia del registro (flow_id:intento). Doble clic o recarga no duplican.', source: WEB, privacy: MONEY,
  },
  remittance_processing_started: {
    display: 'Remittance Processing Started', category: 'Remesas · Operación', description: 'Comienza el procesamiento simulado.',
    trigger: 'Pantalla de procesamiento con la remesa en estado processing.', screen: 'remittance_processing', question: '¿Cuántas operaciones entran a procesamiento?', useCases: ['Monitoreo operativo'],
    dedupe: 'Clave persistente processing:<remittance_id>:<fin>. Una recarga no lo repite.', source: WEB, privacy: NO_PII,
  },
  remittance_completed: {
    display: 'Remittance Completed', category: 'Remesas · Funnel', description: 'El procesamiento confirmó el éxito. Evento crítico de activación, retención y lifecycle.',
    trigger: 'Fin del procesamiento simulado con resultado completed (o fondos recibidos de una transferencia pendiente).', screen: 'remittance_processing',
    question: '¿Cuántas remesas se completan, con qué revenue realizado, y cuál es la primera de cada usuario?', useCases: ['Funnels', 'Retention', 'Lifecycle', 'Revenue Analysis', 'Experiment (métrica primaria)', 'Braze'],
    dedupe: 'Clave persistente completed:<remittance_id>; la transición del ledger solo ocurre una vez. Actualiza user properties solo aquí.', source: WEB, privacy: MONEY, braze: true,
  },
  remittance_pending: {
    display: 'Remittance Pending', category: 'Remesas · Operación', description: 'Aditivo. La operación queda pendiente de fondeo (transferencia bancaria).',
    trigger: 'Fin del procesamiento con pago por transferencia bancaria o escenario QA pending.', screen: 'remittance_processing', question: '¿Cuántas operaciones esperan fondos y cuántas se completan después?', useCases: ['Funnel por método de pago'], dedupe: 'Clave persistente pending:<remittance_id>.', source: WEB, privacy: MONEY,
  },
  remittance_failed: {
    display: 'Remittance Failed', category: 'Remesas · Operación', description: 'La operación falló (sin débito).',
    trigger: 'Fin del procesamiento con resultado failed.', screen: 'remittance_processing', question: '¿Qué fallas transaccionales ocurren y en qué corredores/versiones?', useCases: ['Guardrail del experimento', 'Root Cause Analysis'], dedupe: 'Clave persistente failed:<remittance_id>.', source: WEB, privacy: NO_PII,
  },
  remittance_cancelled: {
    display: 'Remittance Cancelled', category: 'Remesas · Abandono explícito', description: 'Abandono EXPLÍCITO del intento.',
    trigger: '"Cancelar envío" confirmado (pasos 2–5 o tras un fallo) o "Empezar de nuevo" sobre un envío sin terminar.', screen: 'remittance_beneficiary … remittance_review',
    question: '¿En qué paso abandonan explícitamente?', useCases: ['Funnel', 'Braze: recuperación'], dedupe: 'Ventana de 1 s. El abandono inferido NO genera eventos.', source: WEB, privacy: MONEY, braze: true,
  },
  remittance_resumed: {
    display: 'Remittance Resumed', category: 'Remesas · Recuperación', description: 'Se retoma un intento guardado.',
    trigger: '"Retomar envío" en la calculadora cuando existe un intento iniciado sin terminar.', screen: 'remittance_calculator', question: '¿Cuántos intentos pausados se recuperan?', useCases: ['Funnel de recuperación'], dedupe: 'Ventana de 1 s.', source: WEB, privacy: NO_PII,
  },
  remittance_repeat_selected: {
    display: 'Remittance Repeat Selected', category: 'Remesas · Recurrencia', description: 'Se elige repetir un envío anterior (crea un intento y una cotización nuevos).',
    trigger: '"Repetir" en historial, detalle o "Enviar de nuevo" en la pantalla de éxito.', screen: 'remittance_history · transaction_detail · operation_success', question: '¿Cuánto se usa repetir envío y cuánto acelera la segunda remesa?', useCases: ['Retention', 'Conversion Drivers'], dedupe: 'Ventana de 1 s.', source: WEB, privacy: NO_PII,
  },
  remittance_corridor_changed: {
    display: 'Remittance Corridor Changed', category: 'Remesas · Comportamiento', description: 'Cambio de país de origen o destino.',
    trigger: 'onChange de los selectores de país (solo si el corredor cambia).', screen: 'remittance_calculator', question: '¿Los usuarios que comparan corredores convierten menos?', useCases: ['Conversion Drivers'], dedupe: 'Por contador del intento.', source: WEB, privacy: NO_PII,
  },
  remittance_amount_changed: {
    display: 'Remittance Amount Changed', category: 'Remesas · Comportamiento', description: 'Cambio relevante del monto.',
    trigger: 'Debounce de 800 ms, blur o Enter; solo si el valor confirmado cambió. No por tecla.', screen: 'remittance_calculator', question: '¿La sensibilidad al precio se refleja en cambios de monto?', useCases: ['Conversion Drivers', 'Pricing Analysis'], dedupe: 'Por contador del intento; nunca por tecla.', source: WEB, privacy: MONEY,
  },
  remittance_quote_recalculated: {
    display: 'Remittance Quote Recalculated', category: 'Remesas · Pricing', description: 'Recotización válida (nuevo quote_id).',
    trigger: 'Cambio de monto, corredor, método de entrega/pago, incentivo o vencimiento.', screen: 'calculadora, entrega, pago, confirmación', question: '¿Cuántas veces se recotiza antes de convertir?', useCases: ['Conversion Drivers', 'Pricing Analysis'], dedupe: 'Por quote_id.', source: WEB, privacy: MONEY,
  },
  remittance_fee_details_viewed: {
    display: 'Remittance Fee Details Viewed', category: 'Remesas · Comportamiento', description: 'Consulta del detalle de comisiones.',
    trigger: 'Abrir "Ver detalle de comisiones".', screen: 'remittance_calculator', question: '¿Consultar las comisiones se asocia con convertir o abandonar?', useCases: ['Conversion Drivers', 'Experimentation'], dedupe: 'Ventana de 1 s; solo al abrir.', source: WEB, privacy: MONEY,
  },
  remittance_exchange_rate_details_viewed: {
    display: 'Remittance Exchange Rate Details Viewed', category: 'Remesas · Comportamiento', description: 'Consulta del tipo de cambio.',
    trigger: 'Abrir "Tipo de cambio".', screen: 'remittance_calculator', question: '¿La transparencia del FX influye en la conversión?', useCases: ['Conversion Drivers'], dedupe: 'Ventana de 1 s; solo al abrir.', source: WEB, privacy: NO_PII,
  },
  remittance_delivery_options_viewed: {
    display: 'Remittance Delivery Options Viewed', category: 'Remesas · Comportamiento', description: 'Consulta de alternativas de entrega.',
    trigger: 'Abrir "Ver opciones de entrega".', screen: 'remittance_calculator', question: '¿Los usuarios comparan tiempos de entrega?', useCases: ['Conversion Drivers'], dedupe: 'Ventana de 1 s.', source: WEB, privacy: NO_PII,
  },
  remittance_limit_error_shown: {
    display: 'Remittance Limit Error Shown', category: 'Remesas · Fricción', description: 'El monto queda fuera de los límites.',
    trigger: 'Cotización inválida por mínimo o máximo (tras debounce/blur).', screen: 'remittance_calculator', question: '¿Qué tan seguido los límites bloquean envíos?', useCases: ['Conversion Drivers', 'Root Cause'], dedupe: 'Por flow_id + código + monto.', source: WEB, privacy: MONEY,
  },
  remittance_quote_expired: {
    display: 'Remittance Quote Expired', category: 'Remesas · Pricing', description: 'Venció la cotización.',
    trigger: 'Reloj de vigencia en 0, o al entrar/confirmar con una cotización vencida.', screen: 'calculadora, entrega, pago, confirmación', question: '¿Las demoras hacen vencer las cotizaciones?', useCases: ['Conversion Drivers'], dedupe: 'Clave persistente quote_expired:<quote_id>.', source: WEB, privacy: NO_PII,
  },
  remittance_incentive_viewed: {
    display: 'Remittance Incentive Viewed', category: 'Remesas · Incentivos', description: 'Se muestra un incentivo (con su elegibilidad).',
    trigger: 'Calculadora con incentivo de primer envío visible; una vez por elegibilidad.', screen: 'remittance_calculator', question: '¿Cuántos usuarios ven el incentivo?', useCases: ['Incentive Analysis'], dedupe: 'Por flow_id + incentivo + elegibilidad.', source: WEB, privacy: NO_PII,
  },
  remittance_incentive_applied: {
    display: 'Remittance Incentive Applied', category: 'Remesas · Incentivos', description: 'Incentivo aplicado a la cotización.',
    trigger: '"Aplicar" (primer envío) o código promocional válido.', screen: 'remittance_calculator', question: '¿Cuánto cuesta el incentivo y convierte más quien lo aplica?', useCases: ['Incentive Analysis', 'Braze'], dedupe: 'Ventana de 1 s.', source: WEB, privacy: MONEY, braze: true,
  },
  remittance_incentive_rejected: {
    display: 'Remittance Incentive Rejected', category: 'Remesas · Incentivos', description: 'No fue posible aplicar el incentivo.',
    trigger: 'Aplicar sin elegibilidad o código inválido.', screen: 'remittance_calculator', question: '¿Por qué no se aplican los incentivos?', useCases: ['Incentive Analysis'], dedupe: 'Cada intento de aplicación cuenta.', source: WEB, privacy: 'Nunca se envía el código tecleado, solo error_field=promo_code.',
  },
  remittance_saved_beneficiary_selected: {
    display: 'Remittance Saved Beneficiary Selected', category: 'Remesas · Beneficiarios', description: 'Selección de un beneficiario guardado.',
    trigger: 'Clic en un beneficiario frecuente.', screen: 'remittance_beneficiary', question: '¿Los beneficiarios guardados aceleran la conversión?', useCases: ['Conversion Drivers', 'Retention'], dedupe: 'Cada selección cuenta.', source: WEB, privacy: 'Nunca nombre ni cuenta.',
  },
  remittance_new_beneficiary_started: {
    display: 'Remittance New Beneficiary Started', category: 'Remesas · Beneficiarios', description: 'Inicio del registro de un beneficiario.',
    trigger: '"Agregar beneficiario" o primer foco del formulario.', screen: 'remittance_beneficiary', question: '¿Cuántos deben registrar beneficiario nuevo?', useCases: ['Conversion Drivers'], dedupe: 'Una vez por montaje.', source: WEB, privacy: NO_PII,
  },
  remittance_beneficiary_validation_failed: {
    display: 'Remittance Beneficiary Validation Failed', category: 'Remesas · Fricción', description: 'Error de validación en datos del beneficiario.',
    trigger: 'Blur con formato/longitud inválidos o envío del formulario con errores.', screen: 'remittance_beneficiary · remittance_delivery', question: '¿Qué campos generan más errores?', useCases: ['Conversion Drivers', 'Session Replay'], dedupe: 'Una vez por campo+código hasta que se corrige.', source: WEB, privacy: 'Solo el nombre técnico del campo, nunca su valor.',
  },
  remittance_beneficiary_saved: {
    display: 'Remittance Beneficiary Saved', category: 'Remesas · Beneficiarios', description: 'Beneficiario guardado para futuros envíos.',
    trigger: 'Formulario válido con "Guardar para futuros envíos".', screen: 'remittance_beneficiary', question: '¿Cuántos guardan beneficiarios?', useCases: ['Retention'], dedupe: 'Ventana de 1 s.', source: WEB, privacy: 'institution_id es configuración, no dato personal.',
  },
  remittance_bank_changed: {
    display: 'Remittance Bank Changed', category: 'Remesas · Beneficiarios', description: 'Se modifica la institución financiera.',
    trigger: 'Cambio de institución cuando ya había una seleccionada.', screen: 'remittance_beneficiary', question: '¿Dudas sobre la institución de destino?', useCases: ['Conversion Drivers'], dedupe: 'Por institución nueva.', source: WEB, privacy: NO_PII,
  },
  remittance_help_opened: {
    display: 'Remittance Help Opened', category: 'Remesas · Fricción', description: 'Consulta de ayuda contextual.',
    trigger: 'Abrir un tema en "¿Tienes dudas?".', screen: 'calculadora, beneficiario, entrega, pago', question: '¿Dónde se necesita ayuda?', useCases: ['Conversion Drivers', 'Guides & Surveys'], dedupe: 'Por flow_id + tema (ventana 1 s).', source: WEB, privacy: NO_PII,
  },
  remittance_step_back_clicked: {
    display: 'Remittance Step Back Clicked', category: 'Remesas · Fricción', description: 'Regreso a un paso anterior.',
    trigger: 'Enlace "Volver" dentro del journey.', screen: 'pasos 2–5', question: '¿En qué pasos dudan los usuarios?', useCases: ['Conversion Drivers'], dedupe: 'Ventana de 1 s.', source: WEB, privacy: NO_PII,
  },
  remittance_step_retried: {
    display: 'Remittance Step Retried', category: 'Remesas · Recuperación', description: 'Reintento de una operación fallida.',
    trigger: '"Reintentar" tras remittance_failed.', screen: 'remittance_processing', question: '¿Los reintentos recuperan la conversión?', useCases: ['Conversion Drivers'], dedupe: 'Por contador de reintentos.', source: WEB, privacy: NO_PII,
  },
  remittance_payment_method_changed: {
    display: 'Remittance Payment Method Changed', category: 'Remesas · Fricción', description: 'Cambio de método de pago.',
    trigger: 'Seleccionar un método distinto al vigente.', screen: 'remittance_payment', question: '¿Qué métodos se abandonan y por cuáles?', useCases: ['Conversion Drivers'], dedupe: 'Por contador.', source: WEB, privacy: NO_PII,
  },
  remittance_payment_validation_failed: {
    display: 'Remittance Payment Validation Failed', category: 'Remesas · Fricción', description: 'Error de financiación (p. ej. tarjeta rechazada).',
    trigger: 'Continuar con un medio de pago que falla la validación.', screen: 'remittance_payment', question: '¿Cuánto abandono generan los rechazos de pago?', useCases: ['Conversion Drivers', 'Root Cause'], dedupe: 'Cada intento cuenta.', source: WEB, privacy: NO_PII,
  },
  remittance_insufficient_balance_shown: {
    display: 'Remittance Insufficient Balance Shown', category: 'Remesas · Fricción', description: 'El saldo en USD no alcanza.',
    trigger: 'Saldo Minders Pay seleccionado con débito > saldo.', screen: 'remittance_payment', question: '¿Cuántos envíos frena el saldo y se recuperan con otro método o una recarga?', useCases: ['Conversion Drivers', 'Cross-product'], dedupe: 'Por quote_id.', source: WEB, privacy: 'No se envía el saldo del usuario; solo amount_band.',
  },
  remittance_review_edited: {
    display: 'Remittance Review Edited', category: 'Remesas · Fricción', description: 'Edición desde la confirmación.',
    trigger: '"Editar" en una sección de la confirmación.', screen: 'remittance_review', question: '¿Qué se corrige a último momento?', useCases: ['Conversion Drivers'], dedupe: 'Ventana de 1 s.', source: WEB, privacy: NO_PII,
  },
  remittance_continue_later_clicked: {
    display: 'Remittance Continue Later Clicked', category: 'Remesas · Abandono explícito', description: 'El usuario pausa el envío (el intento queda guardado 24 h).',
    trigger: '"Continuar más tarde" en los pasos 2–5.', screen: 'pasos 2–5', question: '¿Cuántos pausan y cuántos retoman?', useCases: ['Funnel de recuperación', 'Braze'], dedupe: 'Ventana de 1 s.', source: WEB, privacy: MONEY, braze: true,
  },
};

export interface ExistingEventDoc {
  category: string;
  trigger: string;
  screen: string;
  properties: string[];
  status?: 'active' | 'candidate_inactive';
  changes?: string;
  braze?: boolean;
}

export const EXISTING_EVENT_DOCS: Record<string, ExistingEventDoc> = {
  onboarding_started: { category: 'Onboarding', trigger: 'Login → "Regístrate gratis" (y "Crear cuenta" desde la calculadora pública).', screen: 'login', properties: ['flow_id', 'flow_name', 'step_name', 'step_order', 'source', 'entry_point', 'account_type', 'product_intent', 'selected_goal', 'onboarding_variant', 'product_area'], braze: true },
  login_submitted: { category: 'Acceso', trigger: 'Iniciar sesión / biometría.', screen: 'login', properties: ['flow_id', 'step_name', 'source', 'login_method', 'validation_status', 'retry_count', 'product_area'] },
  phone_submitted: { category: 'Onboarding · Cuenta creada', trigger: 'Celular válido enviado (se asigna user_id). Hito "cuenta creada".', screen: 'register_phone', properties: ['flow_id', 'step_name', 'validation_status', 'phone_country_code', 'retry_count', 'product_area'], changes: 'Aditivo: Identify $setOnce account_created_at.' },
  personal_data_submitted: { category: 'Onboarding', trigger: 'Formulario de datos personales.', screen: 'register_data', properties: ['flow_id', 'step_name', 'validation_status', 'fields_error_count', 'retry_count', 'product_area'] },
  kyc_document_viewed: { category: 'KYC · KYC iniciado', trigger: 'Montaje de la captura de documento. Hito "KYC iniciado".', screen: 'kyc_doc', properties: ['flow_id', 'step_name', 'kyc_stage', 'document_type', 'provider', 'status', 'retry_count', 'product_area'], changes: 'Aditivo: Identify kyc_status=pending.' },
  kyc_document_uploaded: { category: 'KYC', trigger: 'Continuar con el documento.', screen: 'kyc_doc', properties: ['flow_id', 'step_name', 'kyc_stage', 'document_type', 'provider', 'status', 'retry_count', 'product_area'], changes: 'retry_count refleja reintentos reales (antes siempre 0).' },
  kyc_selfie_viewed: { category: 'KYC', trigger: 'Montaje de la selfie.', screen: 'kyc_selfie', properties: ['flow_id', 'step_name', 'kyc_stage', 'provider', 'status', 'retry_count', 'product_area'] },
  kyc_selfie_uploaded: { category: 'KYC', trigger: 'Continuar con la selfie.', screen: 'kyc_selfie', properties: ['flow_id', 'step_name', 'kyc_stage', 'provider', 'status', 'retry_count', 'product_area'], changes: 'retry_count refleja reintentos reales.' },
  kyc_validation_started: { category: 'KYC', trigger: 'Montaje de la validación.', screen: 'kyc_review', properties: ['flow_id', 'step_name', 'kyc_stage', 'provider', 'status', 'retry_count', 'product_area'] },
  kyc_validation_result: { category: 'KYC · KYC completado/aprobado', trigger: 'Resultado de la validación (aprobado, rechazado, revisión manual). Hitos "KYC completado" (cualquier resultado) y "KYC aprobado" (status=approved).', screen: 'kyc_review · remittance_beneficiary (resolución de revisión manual)', properties: ['flow_id', 'step_name', 'kyc_stage', 'provider', 'result', 'status', 'reason', 'retry_count', 'product_area'], changes: 'Aditivo: retry_count real; reason=identity_not_verified / manual_review_approved; Identify $setOnce kyc_approved_at. Ahora también se envía a Braze.', braze: true },
  kyc_error_shown: { category: 'KYC · Fricción', trigger: 'Error controlado de documento, selfie o validación (escenarios QA).', screen: 'kyc_doc · kyc_selfie · kyc_review', properties: ['flow_id', 'step_name', 'kyc_stage', 'provider', 'result', 'status', 'error_code', 'reason', 'retry_count', 'product_area'], changes: 'Aditivo: parámetro de etapa (document/selfie/validation). Sin cambios para la etapa validation.' },
  kyc_help_opened: { category: 'KYC · Fricción', trigger: 'NUEVO (aditivo). "Ayuda" en un error de KYC.', screen: 'kyc_doc · kyc_selfie · kyc_review', properties: ['flow_id', 'step_name', 'kyc_stage', 'provider', 'error_code', 'retry_count', 'product_area'] },
  pin_created: { category: 'Onboarding', trigger: 'Confirmar PIN.', screen: 'pin_create', properties: ['flow_id', 'step_name', 'validation_status', 'retry_count', 'product_area'] },
  onboarding_completed: { category: 'Onboarding', trigger: 'Montaje de la bienvenida.', screen: 'welcome', properties: ['flow_id', 'step_name', 'completion_status', 'account_type', 'product_intent', 'time_to_complete_seconds', 'product_area'], braze: true },
  onboarding_cta_clicked: { category: 'Onboarding', trigger: '"Ir a mi cuenta" (retoma el envío al exterior si venía de la calculadora).', screen: 'welcome', properties: ['flow_id', 'step_name', 'cta_name', 'cta_position', 'entry_point', 'product_area'] },
  activation_started: { category: 'Activación', trigger: 'Montaje del dashboard.', screen: 'dashboard', properties: ['flow_id', 'step_name', 'source', 'activation_entry_point', 'phase', 'account_status', 'account_type', 'product_area'], braze: true },
  transfer_started: { category: 'Transferencias', trigger: 'Montaje de Transferir (no al volver a editar).', screen: 'transfer', properties: ['flow_id', 'transfer_id', 'transfer_type', 'transfer_method', 'transaction_type', 'transfer_currency', 'entry_point', 'step_name', 'source', 'product_area'], braze: true },
  transfer_recipient_filled: { category: 'Transferencias', trigger: 'Primer destinatario elegido o escrito.', screen: 'transfer', properties: ['flow_id', 'transfer_id', 'recipient_type', 'is_saved_recipient', 'validation_status', 'retry_count', 'step_name', 'product_area'], braze: true },
  transfer_confirmed: { category: 'Transferencias', trigger: '"Confirmar y enviar".', screen: 'transfer_confirm', properties: ['flow_id', 'transfer_id', 'transfer_type', 'transfer_currency', 'transfer_amount_band', 'transfer_fee_usd', 'transaction_status', 'confirmation_method', 'step_name', 'product_area'], braze: true },
  transfer_cancelled: { category: 'Transferencias', trigger: '"Continuar más tarde" o salida del flujo.', screen: 'transfer · transfer_confirm', properties: ['flow_id', 'transfer_id', 'transaction_status', 'cancel_reason', 'retry_count', 'step_name', 'product_area'], braze: true },
  transfer_failed: { category: 'Transferencias', trigger: 'API disponible; hoy no se dispara desde la UI.', screen: '—', properties: ['flow_id', 'transfer_id', 'transaction_status', 'failure_reason', 'error_code', 'retry_count'] },
  first_transaction_completed: { category: 'Activación', trigger: 'Éxito de transferencia, pago de servicio o recarga. NO se emite para remesas (el primer envío internacional se mide con remittance_completed + is_first_remittance).', screen: 'operation_success', properties: ['flow_id', 'transaction_type', 'product_area', 'transaction_currency', 'amount_band', 'completion_status', 'step_name'], braze: true },
  pay_service_started: { category: 'Pagos de servicios', trigger: 'Inicio del pago de servicios.', screen: 'pay_services', properties: ['flow_id', 'step_name', 'phase', 'source', 'source_screen', 'product_area', 'app_section'] },
  pay_service_completed: { category: 'Pagos de servicios', trigger: 'Pago completado.', screen: 'operation_success', properties: ['flow_id', 'service_provider', 'amount_bucket', 'currency', 'payment_method', 'payment_status', 'completion_status', 'service_payment_id', 'step_name', 'product_area'] },
  'Credit Simulation Started': { category: 'Crédito (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Credit Simulation Completed': { category: 'Crédito (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Credit Application Started': { category: 'Crédito (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Credit Application Submitted': { category: 'Crédito (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Credit Application Approved': { category: 'Crédito (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Credit Application Rejected': { category: 'Crédito (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Credit Disbursed': { category: 'Crédito (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Investment Hub Viewed': { category: 'Inversión (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Investment Product Viewed': { category: 'Inversión (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Investment Account Opening Started': { category: 'Inversión (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Investment Account Opened': { category: 'Inversión (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Investment Simulation Started': { category: 'Inversión (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Investment Simulation Completed': { category: 'Inversión (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Investment Purchase Started': { category: 'Inversión (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Investment Purchase Completed': { category: 'Inversión (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
  'Investment Purchase Failed': { category: 'Inversión (candidato)', trigger: 'API canónica, no conectada.', screen: '—', properties: [], status: 'candidate_inactive' },
};

export const COMMON_PROPERTIES = [
  { name: 'event_schema_version', type: 'string', description: 'Versión del contrato de eventos (1.0.0).' },
  { name: 'channel', type: 'string', description: 'Canal (web).' },
  { name: 'platform', type: 'string', description: 'Plataforma (web).' },
  { name: 'app_version', type: 'string', description: 'Versión del build (VITE_APP_VERSION; por defecto package.json = 0.0.0).' },
  { name: 'screen_name', type: 'string', description: 'Ruta hash actual.' },
  { name: 'synthetic_data', type: 'boolean', description: 'true: ambiente de demostración (app y generador).' },
  { name: 'session_id', type: 'number', description: 'Session ID del SDK de Amplitude.' },
  { name: 'user_journey_id', type: 'string', description: 'Id persistente del navegador para correlación.' },
  { name: 'utm_source / utm_medium / utm_campaign / utm_content', type: 'string', description: 'Atribución de la sesión (si existe).' },
];

export const USER_PROPERTIES = [
  { name: 'account_created_at', type: 'ISO date string', op: '$setOnce', when: 'phone_submitted (cuenta creada)', source: 'Registration.tsx' },
  { name: 'kyc_status', type: 'string', op: '$set', when: 'kyc_document_viewed (pending) y kyc_validation_result (approved/rejected/manual_review)', source: 'Registration.tsx · amplitude.ts' },
  { name: 'kyc_approved_at', type: 'ISO date string', op: '$setOnce', when: 'kyc_validation_result con status=approved', source: 'amplitude.ts' },
  { name: 'first_remittance_at', type: 'ISO date string', op: '$setOnce', when: 'remittance_completed', source: 'remittances/analytics.ts' },
  { name: 'last_remittance_at', type: 'ISO date string', op: '$set', when: 'remittance_completed', source: 'remittances/analytics.ts' },
  { name: 'lifetime_remittance_count', type: 'number', op: '$add 1', when: 'remittance_completed', source: 'remittances/analytics.ts' },
  { name: 'lifetime_remittance_volume_usd', type: 'number', op: '$add send_amount_usd', when: 'remittance_completed', source: 'remittances/analytics.ts' },
  { name: 'lifetime_remittance_revenue_usd', type: 'number', op: '$add gross_revenue_usd', when: 'remittance_completed', source: 'remittances/analytics.ts' },
  { name: 'lifetime_incentive_cost_usd', type: 'number', op: '$add incentive_cost_usd', when: 'remittance_completed', source: 'remittances/analytics.ts' },
  { name: 'preferred_corridor', type: 'string', op: '$set (moda del historial)', when: 'remittance_completed', source: 'remittances/analytics.ts' },
  { name: 'preferred_delivery_method', type: 'string', op: '$set (moda)', when: 'remittance_completed', source: 'remittances/analytics.ts' },
  { name: 'preferred_payment_method', type: 'string', op: '$set (moda)', when: 'remittance_completed', source: 'remittances/analytics.ts' },
];
