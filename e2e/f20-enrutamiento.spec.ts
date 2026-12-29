import type { Page } from '@playwright/test'
import { axe, expect, fresh, test } from './fixtures'

async function open(page: Page, hash = '') {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.goto(`/enrutamiento/${hash}`)
  await expect(page.getByRole('heading', { name: 'Enrutamiento', level: 1 })).toBeVisible()
}
const TABS = ['', '#ospf', '#simulador', '#distancias', '#practicar']

test.describe('F20 enrutamiento', () => {
  test('F20-H1 teoría por protocolo y salto a la lección sin recargar', async ({ page }) => {
    await fresh(page)
    await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1))
    await page.getByRole('link', { name: 'Enrutamiento', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Conceptos' })).toBeVisible()
    await page.getByRole('button', { name: 'OSPF', exact: true }).click()
    await expect(page).toHaveURL(/#ospf$/)
    await expect(page.getByRole('heading', { name: 'DR y BDR' })).toBeVisible()
    await page.getByRole('link', { name: 'Ver la lección de OSPF paquete a paquete' }).click()
    await expect(page).toHaveURL(/\/ospf\/$/)
    await expect(page.getByRole('heading', { name: 'Flujo de paquetes' })).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1)
  })

  test('F20-H2 simulador: cada protocolo elige y se recalcula al cortar un enlace', async ({ page }) => {
    await open(page, '#simulador')
    const map = page.getByRole('img', { name: /Red de 5 routers/ })
    await expect(map).toHaveAccessibleName(/R1 → R2 → R3 → R5/)
    await page.getByRole('button', { name: 'RIP', exact: true }).click()
    await expect(map).toHaveAccessibleName(/R1 → R4 → R5/)
    await page.getByRole('button', { name: 'Cortar R4-R5' }).click()
    await expect(map).toHaveAccessibleName(/R1 → R2 → R3 → R5/)
    await page.getByRole('button', { name: 'Cortar R3-R5' }).click()
    await expect(map).toHaveAccessibleName(/Sin camino/)
    await page.getByRole('button', { name: 'Red original' }).click()
    await page.getByRole('button', { name: 'EIGRP', exact: true }).click()
    await expect(page.getByRole('cell', { name: 'Sucesor factible' })).toBeVisible()
  })

  test('F20-H3 distancias: la estática flotante entra cuando cae OSPF', async ({ page }) => {
    await open(page, '#distancias')
    await expect(page.getByText('D 10.1.1.0/24 [90/3072] via 10.0.0.3')).toBeVisible()
    await page.getByRole('button', { name: 'Estática flotante' }).click()
    await expect(page.getByText('O 10.1.1.0/24 [110/20] via 10.0.0.4')).toBeVisible()
    await page.getByRole('checkbox', { name: 'OSPF' }).uncheck()
    await expect(page.getByText('S 10.1.1.0/24 [130/0] via 10.0.0.1')).toBeVisible()
    await page.getByRole('button', { name: 'Prefijo más largo' }).click()
    await expect(page.getByText('R 10.1.1.0/26 [120/2] via 10.0.0.5')).toBeVisible()
  })

  test('F20-H4 practicar: responder, ver la solución y seguir', async ({ page }) => {
    await open(page, '#practicar')
    await page.getByRole('button', { name: 'Coste OSPF' }).click()
    await page.getByRole('group', { name: 'Respuestas' }).getByRole('button').first().click()
    await expect(page.getByText(/Aciertos: [01] de 1/)).toBeVisible()
    await expect(page.getByText(/^Coste de cada enlace/)).toBeVisible()
    await page.getByRole('button', { name: 'Siguiente ejercicio' }).click()
    await expect(page.getByText(/^Coste de cada enlace/)).toBeHidden()
  })

  test('F20-E1 en inglés', async ({ page }) => {
    await open(page, '#distancias')
    await page.getByRole('button', { name: 'English' }).click()
    await expect(page.getByRole('heading', { name: 'Routing', level: 1 })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Lab: which route wins?' })).toBeVisible()
    await page.getByRole('tab', { name: 'Learn' }).click()
    await expect(page.getByRole('heading', { name: 'How the router chooses' })).toBeVisible()
  })

  test('F20-A1 accesibilidad y móvil', async ({ page }) => {
    test.slow()
    await page.setViewportSize({ width: 375, height: 800 })
    for (const hash of TABS) {
      await open(page, hash)
      expect(await axe(page), hash || 'aprende').toEqual([])
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, hash || 'aprende').toBeLessThanOrEqual(0)
    }
  })
})
