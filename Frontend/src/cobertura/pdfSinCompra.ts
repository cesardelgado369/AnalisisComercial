import { api } from '../api/client'
import type { ClienteCobertura, Cobertura, EstadoMes, OpcionVendedor } from '../api/types'
import { circulo, logoParaPdf, nombreArchivo, SinClientesPdf } from '../focos/pdfFocos'
import logoMadomi from '../images/madomi-color.png'
import { formatoEntero, formatoFechaCorta, nombreMes, nombreMesCorto, nombreMesTitulo } from '../utils/formato'
import { nombrePropio } from './estados'

// En blanco y negro, como el PDF de focos (Cesar, 17/11)
const MARGEN = 12
const GRIS = 110
const LINEA = 170
const NEGRO = 20
const FONDO_TITULOS = 228

export interface PedidoPdfSinCompra {
  /** Qué clientes: los que dejaron de comprar o los sin compra en el mes. */
  chip: 'dejaronDeComprar' | 'sinCompraMesActual'
  /** Los filtros de la pantalla (vendedor, día, tipo de producto) y los meses, sin búsqueda ni categoría. */
  consulta: URLSearchParams
  /** Una hoja (o más) por cada uno: el elegido, o todos los que ve la persona sin la casa. */
  vendedores: OpcionVendedor[]
  /** «Lunes · Pastas frescas», si la pantalla está filtrada; null si no. */
  filtrosTexto: string | null
}

/**
 * Los clientes que dejaron de comprar (o sin compra en el mes) en PDF, **una hoja por vendedor**, para dárselas a los
 * vendedores (Checho, 09/12: «una opción para que pueda imprimir como PDF lo que sea sin compra o dejaron de comprar
 * para que le pueda dar a los chicos»). Arriba, vendedor, mes, hasta cuándo hay datos y cuántos son; después la lista,
 * por zona, con la dirección debajo de cada uno y un círculo por mes (lleno, compró; vacío, no compró). Sin la
 * categoría A, B o C (es solo del dueño). Una sola consulta a `/cobertura` con el chip. jsPDF se carga recién acá.
 */
export async function descargarSinCompraPdf(p: PedidoPdfSinCompra) {
  const [{ jsPDF }, { default: autoTable }, r] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    (() => {
      const q = new URLSearchParams(p.consulta)
      q.set('chip', p.chip)
      return api.get<Cobertura>(`/cobertura?${q}`)
    })(),
  ])
  const mes = r.meses[r.meses.length - 1]
  const corteAl = r.kpis.at(-1)?.corteAl ?? null
  const porVendedor = p.vendedores
    .map((v) => ({
      v,
      clientes: r.clientes
        .filter((c) => c.idPersonal === v.id)
        .sort((a, b) => (a.ruta ?? '').localeCompare(b.ruta ?? '', 'es') || a.razonSocial.localeCompare(b.razonSocial, 'es')),
    }))
    .filter((x) => x.clientes.length > 0)
  if (!porVendedor.length) throw new SinClientesPdf()

  const titulo = p.chip === 'dejaronDeComprar' ? 'Dejaron de comprar' : `Sin compra en ${nombreMes(mes)}`
  // El título grande de cada hoja (Cesar, 09/12)
  const tituloGrande = p.chip === 'dejaronDeComprar' ? 'CLIENTES QUE DEJARON DE COMPRAR' : `CLIENTES SIN COMPRA EN ${nombreMes(mes).toUpperCase()}`
  const logo = await logoParaPdf(logoMadomi).catch(() => null)
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' })
  const ancho = doc.internal.pageSize.getWidth()
  const alto = doc.internal.pageSize.getHeight()
  doc.setProperties({ title: `${titulo} · ${nombreMesTitulo(mes)} ${mes.slice(0, 4)}`, creator: 'Madomi Pastas' })
  const vendedorDePagina: string[] = []

  porVendedor.forEach(({ v, clientes }, iv) => {
    if (iv > 0) doc.addPage()
    const nombre = nombrePropio(v.nombre)
    let y = MARGEN + 2

    doc.setFont('helvetica', 'bold').setFontSize(16).setTextColor(NEGRO)
    doc.text(tituloGrande, MARGEN, y + 4)
    doc.setFont('helvetica', 'normal')
    if (logo) {
      const altoLogo = 8
      doc.addImage(logo.datos, 'PNG', ancho - MARGEN - altoLogo * logo.proporcion, MARGEN - 3, altoLogo * logo.proporcion, altoLogo, 'logo-madomi')
    }
    y += 9

    const datos: [string, string][] = [
      ['VENDEDOR', nombre],
      ['MES', `${nombreMesTitulo(mes)} ${mes.slice(0, 4)}`],
      ['DATOS AL', corteAl ? formatoFechaCorta(corteAl) : 'mes cerrado'],
      ['CLIENTES', formatoEntero(clientes.length)],
    ]
    const anchos = [0.4, 0.24, 0.18, 0.18].map((f) => f * (ancho - 2 * MARGEN))
    doc.setDrawColor(LINEA)
    let x = MARGEN
    datos.forEach(([t, valor], k) => {
      doc.rect(x, y, anchos[k], 10.5)
      doc.setFont('helvetica', 'normal').setFontSize(6.5).setTextColor(GRIS).text(t, x + 2.5, y + 3.6)
      doc.setFont('helvetica', 'bold').setFontSize(10.5).setTextColor(NEGRO)
      doc.text(doc.splitTextToSize(valor, anchos[k] - 5)[0] ?? '', x + 2.5, y + 8.2)
      x += anchos[k]
    })
    doc.setFont('helvetica', 'normal')
    y += 15
    if (p.filtrosTexto) {
      doc.setFontSize(8.5).setTextColor(70).text(`Solo: ${p.filtrosTexto}`, MARGEN, y)
      y += 5
    }

    // La referencia de los círculos (el título ya está arriba, grande)
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(70)
    const xLeyenda = MARGEN + 2.2
    circulo(doc, xLeyenda, y - 1.2, true)
    doc.text('compró', xLeyenda + 3.5, y)
    circulo(doc, xLeyenda + 18, y - 1.2, false)
    doc.text('no compró', xLeyenda + 21.5, y)

    const estados = new Map(clientes.map((c) => [String(c.idCliente), c.meses]))
    autoTable(doc, {
      startY: y + 3,
      margin: { left: MARGEN, right: MARGEN, top: MARGEN + 8, bottom: 16 },
      didDrawPage: (d) => {
        if (d.pageNumber === 1) return
        doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(NEGRO)
        doc.text(`${nombre} (continuación)`, MARGEN, MARGEN + 4)
        doc.setFont('helvetica', 'normal')
      },
      head: [['#', 'Cliente', 'Cód.', ...r.meses.map((m) => nombreMesCorto(m))]],
      body: clientes.map((c: ClienteCobertura, k) => [
        String(k + 1),
        c.direccion ? `${c.razonSocial}\n${nombrePropio(c.direccion)}` : c.razonSocial,
        String(c.idCliente),
        ...c.meses.map((e) => (e === 'fueraDeCartera' ? '—' : '')),
      ]),
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 1.6, lineColor: LINEA, lineWidth: 0.2, textColor: NEGRO, valign: 'middle', minCellHeight: 8 },
      headStyles: { fillColor: FONDO_TITULOS, textColor: NEGRO, fontStyle: 'bold', fontSize: 7.5, halign: 'center', valign: 'middle' },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 'auto', fontStyle: 'bold' },
        2: { cellWidth: 14, halign: 'center' },
        ...Object.fromEntries(r.meses.map((_, i) => [i + 3, { cellWidth: 16, halign: 'center' as const }])),
      },
      didDrawCell: (d) => {
        const i = d.column.index - 3
        if (d.section !== 'body' || i < 0) return
        const e: EstadoMes | undefined = estados.get(String((d.row.raw as string[])[2]))?.[i]
        if (!e || e === 'fueraDeCartera') return
        circulo(doc, d.cell.x + d.cell.width / 2, d.cell.y + d.cell.height / 2, e === 'compro')
      },
    })
    while (vendedorDePagina.length < doc.getNumberOfPages()) vendedorDePagina.push(nombre)
  })

  const total = doc.getNumberOfPages()
  for (let n = 1; n <= total; n++) {
    doc.setPage(n)
    doc.setFontSize(7.5).setTextColor(GRIS)
    doc.text(`${vendedorDePagina[n - 1] ?? ''} · ${titulo} · ${nombreMes(mes)}${corteAl ? ` al ${formatoFechaCorta(corteAl)}` : ''}`, MARGEN, alto - 8)
    doc.text(`Página ${n} de ${total}`, ancho - MARGEN, alto - 8, { align: 'right' })
  }

  const quien = porVendedor.length === 1 ? nombreArchivo(porVendedor[0].v.nombre) : 'por-vendedor'
  doc.save(`${p.chip === 'dejaronDeComprar' ? 'dejaron-de-comprar' : 'sin-compra'}_${mes.slice(0, 7)}_${quien}.pdf`)
}
