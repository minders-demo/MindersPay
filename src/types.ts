export type Screen = 
  | 'login'
  | 'register_phone' 
  | 'register_data' 
  | 'kyc_doc' 
  | 'kyc_selfie' 
  | 'kyc_review' 
  | 'pin_create' 
  | 'terms' 
  | 'welcome' 
  | 'dashboard' 
  | 'transfer' 
  | 'transfer_confirm' 
  | 'transaction_detail'
  | 'products' 
  | 'finance'
  | 'movements'
  | 'topup_channel'
  | 'topup_instructions'
  | 'topup_cash'
  | 'topup_success'
  | 'notifications'
  | 'market'
  | 'market_hub'
  | 'cdt_digital'
  | 'daily_yield'
  | 'investment_hub'
  | 'cards'
  | 'card_manage'
  | 'card_pin'
  | 'card_detail'
  | 'charge_qr'
  | 'mobile_topup'
  | 'operation_success'
  | 'sales_stats'
  | 'create_payment_link'
  | 'business_dashboard'
  | 'insurance_detail'
  | 'insurance_wizard'
  | 'insurance_hub'
  | 'credit_sign'
  | 'credit_offer'
  | 'pocket_detail'
  | 'create_pocket'
  | 'savings_hub'
  | 'referrals'
  | 'benefits'
  | 'ai_support'
  | 'security'
  | 'catalog'
  | 'profile'
  | 'pay_services'
  | 'integration_console'
  // Envíos internacionales
  | 'remittance_calculator'
  | 'remittance_beneficiary'
  | 'remittance_delivery'
  | 'remittance_payment'
  | 'remittance_review'
  | 'remittance_processing'
  | 'remittance_history';

export interface TransferData {
  amount: string;
  recipient: string;
  successType?: 'transfer' | 'pin' | 'credit' | 'pay_services' | 'mobile_topup' | 'topup' | 'remittance';
  /** true cuando el usuario regresa desde la confirmación para editar la transferencia. */
  editing?: boolean;
  /** Cómo se diligenció el destinatario (solo navegación local, no se envía). */
  recipientMethod?: 'contact_selected' | 'manual_input';
  /** Envíos internacionales: operación a mostrar en éxito o detalle. */
  remittanceId?: string;
}

export interface Movement {
  id: string;
  type: "transfer_out" | "transfer_in" | "purchase" | "remittance_out";
  status: "completed" | "pending" | "processing" | "failed";
  amount: number;
  formattedAmount: string;
  recipientName: string;
  concept: string;
  category: string;
  createdAtISO: string;
  dateLabel: string;
  timeLabel: string;
  operationNumber: string;
  /** Envíos internacionales: id de la remesa (abre su detalle). */
  remittanceId?: string;
  /** false si el movimiento no afecta el saldo en USD (p. ej. pagado con tarjeta). */
  affectsBalance?: boolean;
}
