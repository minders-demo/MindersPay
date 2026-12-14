import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { Movement } from '../types';
import { formatUSD } from '../utils/format';
import {
  REMITTANCES_CHANGED_EVENT,
  balanceDebitTotal,
  getLedger,
  installIdentityListener,
  type RemittanceRecord,
} from '../remittances/store';
import { COUNTRIES } from '../remittances/config';
import { formatMoney } from '../remittances/money';

interface MovementsContextType {
  transactions: Movement[];
  addTransaction: (movement: Movement) => void;
  balance: number;
  updateBalance: (amount: number, operation?: 'add' | 'subtract') => void;
  getLatestTransaction: () => Movement | undefined;
}

const MovementsContext = createContext<MovementsContextType | undefined>(undefined);

const initialMockTransactions: Movement[] = [
  {
    id: '1',
    type: 'purchase',
    status: 'completed',
    amount: 4.5,
    formattedAmount: '- $4.50',
    recipientName: 'Starbucks Coffee',
    concept: 'Gastos diarios',
    category: 'Alimentación',
    createdAtISO: new Date().toISOString(),
    dateLabel: 'Hoy',
    timeLabel: '14:20',
    operationNumber: '#MP-123',
  },
  {
    id: '2',
    type: 'transfer_in',
    status: 'completed',
    amount: 125.00,
    formattedAmount: '+ $125.00',
    recipientName: 'Martin Arzuaga',
    concept: 'Transferencia Recibida',
    category: 'Transferencias',
    createdAtISO: new Date().toISOString(),
    dateLabel: 'Hoy',
    timeLabel: '09:15',
    operationNumber: '#MP-456',
  },
];

// ─── Envíos internacionales ──────────────────────────────────────────────────
// Las remesas viven en su propio ledger (src/remittances/store.ts), persistido
// por usuario. Aquí solo se PROYECTAN como movimientos y se descuenta su
// débito del saldo. El saldo es derivado: una remesa fallida no descuenta y
// recargar la página no vuelve a debitar.
function remittanceToMovement(record: RemittanceRecord): Movement {
  const fromBalance = record.paymentMethod === 'minders_balance';
  const date = new Date(record.confirmedAt);
  const isToday = date.toDateString() === new Date().toDateString();
  const amountUsd = fromBalance ? record.quote.balanceDebitUsd : record.quote.totalPayableUsd;
  return {
    id: record.remittanceId,
    type: 'remittance_out',
    status: record.status,
    amount: amountUsd,
    formattedAmount: fromBalance
      ? `- ${formatUSD(amountUsd)}`
      : `- ${formatMoney(record.quote.totalPayable, record.quote.sourceCurrency)}`,
    recipientName: `${record.beneficiary.displayName} · ${COUNTRIES[record.quote.destination].name}`,
    concept: 'Envío al exterior',
    category: 'Envíos internacionales',
    createdAtISO: record.confirmedAt,
    dateLabel: isToday ? 'Hoy' : date.toLocaleDateString(),
    timeLabel: date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    operationNumber: record.operationNumber,
    remittanceId: record.remittanceId,
    affectsBalance: fromBalance && record.status !== 'failed',
  };
}

function readRemittanceState() {
  return {
    movements: getLedger().map(remittanceToMovement),
    debit: balanceDebitTotal(),
  };
}

export const MovementsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [baseTransactions, setTransactions] = useState<Movement[]>(initialMockTransactions);

  // Balance inicial en USD (comportamiento existente).
  const [baseBalance, setBalance] = useState<number>(2847.50);

  const [remittances, setRemittances] = useState(readRemittanceState);

  useEffect(() => {
    installIdentityListener();
    const refresh = () => setRemittances(readRemittanceState());
    window.addEventListener(REMITTANCES_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(REMITTANCES_CHANGED_EVENT, refresh);
  }, []);

  const addTransaction = (movement: Movement) => {
    setTransactions(prev => [movement, ...prev]);
  };

  const updateBalance = (amount: number, operation: 'add' | 'subtract' = 'subtract') => {
    setBalance(prev =>
      operation === 'add' ? prev + amount : prev - amount
    );
  };

  const transactions = useMemo(() => {
    if (remittances.movements.length === 0) return baseTransactions;
    return [...remittances.movements, ...baseTransactions].sort(
      (a, b) => new Date(b.createdAtISO).getTime() - new Date(a.createdAtISO).getTime()
    );
  }, [baseTransactions, remittances.movements]);

  const balance = Math.round((baseBalance - remittances.debit) * 100) / 100;

  const getLatestTransaction = () => transactions[0];

  return (
    <MovementsContext.Provider value={{ transactions, addTransaction, balance, updateBalance, getLatestTransaction }}>
      {children}
    </MovementsContext.Provider>
  );
};

export const useMovements = () => {
  const context = useContext(MovementsContext);
  if (!context) {
    throw new Error('useMovements must be used within a MovementsProvider');
  }
  return context;
};
