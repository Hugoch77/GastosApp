/**
 * Compras a meses sin intereses (MSI).
 *
 * - Como BBVA: cada mensualidad es total / meses redondeada HACIA ARRIBA a pesos enteros;
 *   la última cuota es el saldo que queda, así la suma siempre es exactamente el total.
 *   (Verificado contra un estado de cuenta real: el saldo pendiente coincide centavo a centavo.)
 * - La primera cuota cae en el estado de cuenta de la compra; cada cuota siguiente,
 *   en el estado siguiente.
 */
import { nextCutOnOrAfter, statementCutFor, type CutSchedule } from './billing'
import { addDays, type IsoDate } from './dates'
import { assertCents } from './money'

export interface InstallmentPayment {
  /** 1 = primera mensualidad */
  number: number
  /** Fecha de corte del estado de cuenta donde se cobra */
  cutDate: IsoDate
  amountCents: number
}

export function splitInstallments(
  totalCents: number,
  months: number,
): number[] {
  assertCents(totalCents)
  if (totalCents < 0) {
    throw new Error(
      `El total de una compra a meses no puede ser negativo: ${totalCents}`,
    )
  }
  if (!Number.isInteger(months) || months < 1) {
    throw new Error(`Número de meses inválido: ${months}`)
  }

  // Redondeo hacia arriba a pesos enteros (100 centavos), igual que BBVA.
  const monthlyCents = Math.ceil(totalCents / months / 100) * 100
  const parts: number[] = []
  let remaining = totalCents
  for (let i = 0; i < months - 1; i++) {
    // Con montos muy chicos la mensualidad redondeada podría pasarse del saldo;
    // en ese caso la cuota toma lo que quede.
    const part = Math.min(monthlyCents, remaining)
    parts.push(part)
    remaining -= part
  }
  parts.push(remaining)
  return parts
}

export function installmentSchedule(
  purchaseDate: IsoDate,
  totalCents: number,
  months: number,
  schedule: CutSchedule,
): InstallmentPayment[] {
  let cutDate = statementCutFor(purchaseDate, schedule)
  return splitInstallments(totalCents, months).map((amountCents, i) => {
    const payment = { number: i + 1, cutDate, amountCents }
    cutDate = nextCutOnOrAfter(addDays(cutDate, 1), schedule.cutDay)
    return payment
  })
}
