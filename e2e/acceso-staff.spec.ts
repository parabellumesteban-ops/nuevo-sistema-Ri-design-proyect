import { expect, test } from '@playwright/test'
import { EMAIL, PASSWORD, alerta, entrar, guardarSecreto } from './sesion'
import { codigoTotp } from './totp'

test.describe.configure({ mode: 'serial' })

let secreto = ''

test('sin sesión, el panel manda al login y las respuestas llevan CSP', async ({ page }) => {
  const respuesta = await page.goto('/usuarios')
  await expect(page).toHaveURL(/\/login$/)
  expect(respuesta?.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
})

test('contraseña incorrecta y correo inexistente dan el mismo mensaje', async ({ page }) => {
  await entrar(page, EMAIL, 'esta-no-es-la-contraseña')
  await expect(alerta(page)).toHaveText('Correo o contraseña incorrectos.')
  await entrar(page, 'nadie@ruiz.test', 'esta-no-es-la-contraseña')
  await expect(alerta(page)).toHaveText('Correo o contraseña incorrectos.')
})

test('primer acceso: no se entra al panel sin activar el 2FA', async ({ page }) => {
  await entrar(page, EMAIL, PASSWORD)
  await expect(page).toHaveURL(/\/activar-2fa$/)

  // Con sesión pero sin 2FA, cualquier página del panel regresa aquí.
  await page.goto('/usuarios')
  await expect(page).toHaveURL(/\/activar-2fa$/)

  await page.getByLabel('Confirma tu contraseña').fill(PASSWORD)
  await page.getByRole('button', { name: 'Continuar' }).click()
  secreto = (await page.getByTestId('secreto-totp').textContent()) ?? ''
  expect(secreto.length).toBeGreaterThan(15)

  await page.getByLabel('Código').fill('000000')
  await page.getByRole('button', { name: 'Activar' }).click()
  await expect(alerta(page)).toContainText('Código incorrecto')

  await page.getByLabel('Código').fill(codigoTotp(secreto))
  await page.getByRole('button', { name: 'Activar' }).click()
  await expect(page.getByRole('heading', { name: 'Hola, Admin de Prueba' })).toBeVisible()
  await expect(page.getByText('· Administrador')).toBeVisible()
  guardarSecreto(secreto)
})

test('siguientes accesos piden el código; el admin da de alta y de baja a una persona', async ({ page }) => {
  await entrar(page, EMAIL, PASSWORD)
  await expect(page).toHaveURL(/\/login\/2fa$/)

  // Con la contraseña sola todavía no hay sesión.
  await page.goto('/')
  await expect(page).toHaveURL(/\/login$/)

  await entrar(page, EMAIL, PASSWORD)
  await page.getByLabel('Código').fill(codigoTotp(secreto))
  await page.getByRole('button', { name: 'Verificar' }).click()
  await expect(page.getByRole('heading', { name: 'Hola, Admin de Prueba' })).toBeVisible()

  await page.getByRole('link', { name: 'Usuarios' }).click()
  const correo = `caja.${Date.now()}@ruiz.test`
  await page.getByLabel('Nombre').fill('Caja de Prueba')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Rol').selectOption('cobranza_caja')
  await page.getByRole('button', { name: 'Crear usuario' }).click()
  const passwordInicial = (await page.getByTestId('password-inicial').textContent()) ?? ''
  expect(passwordInicial.length).toBeGreaterThanOrEqual(20)

  const fila = page.getByRole('row', { name: new RegExp(correo.replaceAll('.', '\\.')) })
  await expect(fila).toContainText('Cobranza / caja')
  await expect(fila).toContainText('2FA pendiente')

  // La persona nueva entra con su contraseña inicial y cae en la activación del 2FA…
  const otro = await page.context().browser()!.newContext()
  const paginaCaja = await otro.newPage()
  await entrar(paginaCaja, correo, passwordInicial)
  await expect(paginaCaja).toHaveURL(/\/activar-2fa$/)

  // …y al desactivarla con confirmación y motivo (M-40) pierde el acceso en su siguiente petición.
  await fila.locator('summary', { hasText: 'Desactivar' }).click()
  await fila.getByLabel('Motivo de la acción').fill('Baja operativa de prueba E2E')
  await fila.getByRole('button', { name: 'Confirmar desactivación' }).click()
  await expect(fila).toContainText('Desactivado')
  await paginaCaja.goto('/')
  await expect(paginaCaja).toHaveURL(/\/login/)
  await otro.close()

  await page.getByRole('button', { name: 'Salir' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await page.goto('/')
  await expect(page).toHaveURL(/\/login$/)
})
