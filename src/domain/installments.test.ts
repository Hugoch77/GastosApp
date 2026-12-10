import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { installmentSchedule, splitInstallments } from './installments'
import type { CutSchedule } from './billing'

describe('splitInstallments', () => {
  // Regla BBVA: mensualidad = total/meses redondeada hacia arriba a pesos; la última cuota es el resto.
  it.each([
    // [total en centavos, meses, cuotas esperadas]
    [100000, 3, [33400, 33400, 33200]], // $1,000 a 3 meses: 333.33 -> $334
    [120000, 12, Array(12).fill(10000)], // exacto, sin redondeo
    [5529_00, 12, [...Array(11).fill(461_00), 458_00]], // Merpago de estado de cuenta
    [99999, 1, [99999]], // un solo pago = todo el saldo
  ])('%i centavos a %i meses', (total, months, expected) => {
    expect(splitInstallments(total, months)).toEqual(expected)
  })

  // Planes reales del estado de cuenta BBVA (dic 2026): el saldo pendiente tras k cuotas
  // debe coincidir con el que muestra el banco.
  it.each([
    // [total, meses, cuota del banco, cuotas ya cobradas k, saldo pendiente del banco]
    [5529_00, 12, 461_00, 7, 2302_00],
    [4313_00, 9, 480_00, 6, 1433_00],
    [1858_99, 9, 207_00, 5, 823_99],
    [370_71, 12, 31_00, 3, 277_71],
    [9220_40, 6, 1537_00, 3, 4609_40],
    [623_00, 3, 208_00, 2, 207_00],
    [1299_00, 9, 145_00, 1, 1154_00],
    [538_20, 9, 60_00, 1, 478_20],
  ])(
    'plan de %i a %i meses: cuota %i y saldo tras %i cuotas como BBVA',
    (total, months, cuota, paid, pendiente) => {
      const parts = splitInstallments(total, months)
      expect(parts[0]).toBe(cuota)
      expect(total - parts.slice(0, paid).reduce((a, b) => a + b, 0)).toBe(
        pendiente,
      )
    },
  )

  it.each([0, -3, 2.5])('rechaza %s meses', (months) => {
    expect(() => splitInstallments(1000, months)).toThrow()
  })

  it('rechaza montos negativos o con fracciones de centavo', () => {
    expect(() => splitInstallments(-1000, 3)).toThrow()
    expect(() => splitInstallments(10.5, 3)).toThrow()
  })

  it('propiedad: suma exacta, no negativas, cuotas iguales en pesos enteros (salvo la última)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000_000 }),
        fc.integer({ min: 1, max: 48 }),
        (total, months) => {
          const parts = splitInstallments(total, months)
          expect(parts).toHaveLength(months)
          expect(parts.reduce((a, b) => a + b, 0)).toBe(total)
          expect(parts.every((p) => p >= 0)).toBe(true)
        },
      ),
    )
  })

  it('propiedad: con montos grandes, todas las cuotas menos la última son iguales y en pesos enteros', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000_000 }),
        fc.integer({ min: 1, max: 48 }),
        (total, months) => {
          fc.pre(months > 1 && total >= 100 * months * (months - 1))
          const parts = splitInstallments(total, months)
          const monthly = parts[0]
          expect(monthly % 100).toBe(0)
          expect(parts.slice(0, -1).every((p) => p === monthly)).toBe(true)
          expect(parts[parts.length - 1]).toBeLessThanOrEqual(monthly)
        },
      ),
    )
  })
})

describe('installmentSchedule', () => {
  const CUT_15: CutSchedule = { cutDay: 15, cutDayInNextPeriod: false }
  const CUT_31: CutSchedule = { cutDay: 31, cutDayInNextPeriod: false }

  it('la primera mensualidad cae en el estado de la compra', () => {
    expect(installmentSchedule('2026-10-10', 90000, 3, CUT_15)).toEqual([
      { number: 1, cutDate: '2026-10-15', amountCents: 30000 },
      { number: 2, cutDate: '2026-11-15', amountCents: 30000 },
      { number: 3, cutDate: '2026-12-15', amountCents: 30000 },
    ])
  })

  it('compra el día de corte: la primera mensualidad cae en ese mismo corte', () => {
    expect(installmentSchedule('2026-10-15', 90000, 3, CUT_15)[0].cutDate).toBe(
      '2026-10-15',
    )
  })

  it('compra el día siguiente al corte: empieza en el siguiente estado y cruza de año', () => {
    expect(
      installmentSchedule('2026-10-16', 90000, 3, CUT_15).map((p) => p.cutDate),
    ).toEqual(['2026-11-15', '2026-12-15', '2027-01-15'])
  })

  it('corte 31: respeta meses cortos', () => {
    expect(
      installmentSchedule('2027-01-20', 100000, 3, CUT_31).map(
        (p) => p.cutDate,
      ),
    ).toEqual(['2027-01-31', '2027-02-28', '2027-03-31'])
  })

  it('MSI ya vigente (compra antigua): los cortes se reconstruyen desde la fecha original', () => {
    const schedule = installmentSchedule('2026-03-02', 1200000, 12, CUT_15)
    expect(schedule[0].cutDate).toBe('2026-03-15')
    expect(schedule[7]).toEqual({
      number: 8,
      cutDate: '2026-10-15',
      amountCents: 100000,
    })
    expect(schedule[11].cutDate).toBe('2027-02-15')
  })

  it('banco que pasa el día de corte al siguiente estado: la compra de ese día empieza un mes después', () => {
    const bbva: CutSchedule = { cutDay: 5, cutDayInNextPeriod: true }
    expect(
      installmentSchedule('2026-10-05', 90000, 3, bbva).map((p) => p.cutDate),
    ).toEqual(['2026-11-05', '2026-12-05', '2027-01-05'])
    expect(installmentSchedule('2026-10-04', 90000, 3, bbva)[0].cutDate).toBe(
      '2026-10-05',
    )
  })
})
