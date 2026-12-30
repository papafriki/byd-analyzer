// ============================================
// BYD ANALYZER - SCRIPT COMPLETO
// ============================================

// Variables globales
let dataTable = null;
let isUploading = false;
let allStats = null;
let currentBackupFile = null;
let backupFileInfo = null;
let currentEnergyData = null; 
let customCalculation = false;
let currentPeriod = { type: 'all', from: '', to: '' };

// Inicializar al cargar
document.addEventListener('DOMContentLoaded', function() {
    initializeApp();
    setupEventListeners();
    checkDatabaseStatus();
});

function initializeApp() { 
    setupPeriodFilter();
    loadDashboardStats();
    loadTripsTable();
    setupUpload();
    initializeBackupSystem();
    initializeEnergyComparison();
    
    // Actualizar cada 30 segundos
    setInterval(loadDashboardStats, 30000);
}

function setupEventListeners() {
    // Navegación suave para navbar sticky
    document.querySelectorAll('a.nav-link').forEach(link => {
        link.addEventListener('click', function(e) {
            e.preventDefault();
            const targetId = this.getAttribute('href').substring(1);
            const targetElement = document.getElementById(targetId);
            
            if (targetElement) {
                targetElement.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
                updateActiveNavLink(targetId);
            }
        });
    });
    
    // Actualizar enlace activo al hacer scroll
    window.addEventListener('scroll', updateActiveNavOnScroll);
}

function updateActiveNavLink(sectionId) {
    document.querySelectorAll('a.nav-link').forEach(link => {
        link.classList.remove('active');
        if (link.getAttribute('href') === `#${sectionId}`) {
            link.classList.add('active');
        }
    });
}

function updateActiveNavOnScroll() {
    // En el mismo orden que en la página
    const sections = ['dashboard', 'trips', 'consumption', 'comparison', 'upload', 'backup'];
    let current = sections[0];
    
    for (const sectionId of sections) {
        const section = document.getElementById(sectionId);
        // Posición en pantalla: vale también para secciones dentro de otras
        if (section && section.getBoundingClientRect().top <= 170) {
            current = sectionId;
        }
    }
    
    // Al final de la página, la última sección puede no llegar arriba
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
        current = sections[sections.length - 1];
    }
    updateActiveNavLink(current);
}

// Precio de la luz configurado en el servidor (.env)
function getElectricityPrice() {
    return allStats?.general?.electricity_price ?? 0.15;
}

// ===== PERIODO =====
function toDateInput(date) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatDay(isoDay) {
    return isoDay.split('-').reverse().join('/');
}

// Parámetros de fecha para la API: '' si se muestran todos los viajes
function periodQuery(prefix) {
    const params = new URLSearchParams();
    if (currentPeriod.from) params.set('from', currentPeriod.from);
    if (currentPeriod.to) params.set('to', currentPeriod.to);
    const query = params.toString();
    return query ? prefix + query : '';
}

function setupPeriodFilter() {
    document.querySelectorAll('[data-period]').forEach(button => {
        button.addEventListener('click', () => {
            // Las fechas se eligen junto al botón que se ha pulsado
            button.closest('.period-filter').appendChild(document.getElementById('periodCustom'));
            selectPeriod(button.dataset.period);
        });
    });
    
    const form = document.getElementById('periodCustom');
    form.addEventListener('submit', event => {
        event.preventDefault();
        const from = document.getElementById('periodFrom').value;
        const to = document.getElementById('periodTo').value;
        if (from > to) {
            showToast('La fecha inicial es posterior a la final', 'warning');
            return;
        }
        applyPeriod({ type: 'custom', from, to });
    });
}

function selectPeriod(type) {
    const today = new Date();
    const year = today.getFullYear();
    
    document.getElementById('periodCustom').classList.toggle('d-none', type !== 'custom');
    markPeriodButton(type);
    
    if (type === 'month') {
        applyPeriod({ type, from: toDateInput(new Date(year, today.getMonth(), 1)), to: toDateInput(today) });
    } else if (type === 'year') {
        applyPeriod({ type, from: `${year}-01-01`, to: toDateInput(today) });
    } else if (type === 'all') {
        applyPeriod({ type, from: '', to: '' });
    } else {
        // Fechas a elegir: se aplican al pulsar "Ver"
        const from = document.getElementById('periodFrom');
        const to = document.getElementById('periodTo');
        if (!from.value) from.value = currentPeriod.from || `${year}-01-01`;
        if (!to.value) to.value = currentPeriod.to || toDateInput(today);
        from.focus();
    }
}

function markPeriodButton(type) {
    document.querySelectorAll('[data-period]').forEach(button => {
        const active = button.dataset.period === type;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', active);
    });
}

function applyPeriod(period) {
    currentPeriod = period;
    loadDashboardStats();
    loadTripsTable();
}

// Diferencia con el mismo periodo del año anterior
function showComparison() {
    const note = document.getElementById('periodNote');
    const cmp = allStats.comparison;
    const now = allStats.general;
    const rows = {
        statTripsCompare: ['total_trips', 0, 0],
        statDistanceCompare: ['total_distance', 0, 0],
        statConsumptionCompare: ['total_consumption', 0, 0],
        statEfficiencyCompare: ['avg_efficiency', 2, 1]
    };
    
    Object.entries(rows).forEach(([id, [field, decimals, isBetterHigher]]) => {
        const el = document.getElementById(id);
        const before = cmp?.available ? cmp.general[field] : 0;
        el.className = 'stat-compare';
        el.innerHTML = '';
        if (!before || !now.total_trips) return;
        
        const change = (now[field] - before) / before * 100;
        const icon = change > 0 ? 'arrow-up' : change < 0 ? 'arrow-down' : 'dash';
        if (isBetterHigher && Math.abs(change) >= 0.5) {
            el.classList.add(change > 0 ? 'text-success' : 'text-danger');
        }
        el.innerHTML = `<i class="bi bi-${icon}"></i> ${Math.abs(change).toFixed(0)} % · antes ${before.toFixed(decimals)}`;
    });
    
    if (!currentPeriod.from) {
        note.textContent = 'Todos los viajes registrados.';
    } else if (!now.total_trips) {
        note.textContent = `Sin viajes del ${formatDay(currentPeriod.from)} al ${formatDay(currentPeriod.to)}. Puede que falte subir el último archivo del coche.`;
    } else {
        const range = `Del ${formatDay(currentPeriod.from)} al ${formatDay(cmp.current_to)}`;
        if (cmp.available) {
            note.textContent = `${range}, comparado con el mismo periodo del año anterior (del ${formatDay(cmp.from)} al ${formatDay(cmp.to)}).`;
        } else if (cmp.first_day) {
            note.textContent = `${range}. No se compara con el año anterior porque solo hay viajes desde el ${formatDay(cmp.first_day)}.`;
        } else {
            note.textContent = `${range}. No hubo viajes en el mismo periodo del año anterior.`;
        }
    }
}

// ===== DASHBOARD =====
async function loadDashboardStats() {
    const period = currentPeriod;
    try {
        // Mostrar spinners mientras carga
        const statIds = ['statTrips', 'statDistance', 'statConsumption', 'statEfficiency'];
        statIds.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
        });
        
        const response = await fetch('/api/consumption' + periodQuery('?'));
        const stats = await response.json();
        if (period !== currentPeriod) return; // Se cambió de periodo mientras cargaba
        allStats = stats;
        
        const general = allStats.general;
        document.getElementById('statTrips').textContent = general.total_trips || 0;
        document.getElementById('statDistance').textContent = general.total_distance ? general.total_distance.toFixed(0) : 0;
        document.getElementById('statConsumption').textContent = general.total_consumption ? general.total_consumption.toFixed(0) : 0;
        document.getElementById('statEfficiency').textContent = general.avg_efficiency ? general.avg_efficiency.toFixed(1) : '0.0';
        document.getElementById('statConsumption100').textContent = 
            general.avg_efficiency ? `${(100 / general.avg_efficiency).toFixed(1)} kWh/100 km` : '';
        showComparison();
        
        loadMonthlyChart();
        loadDistanceChart();
        loadEfficiencyChart();
        loadSpeedChart();
        loadTrendChart();
        loadUsualTrips();
        loadDetailedStats();
        
    } catch (error) {
        console.error('Error cargando estadísticas:', error);
    }
}

// ===== VIAJES (DataTable con botón personalizado de costes) =====
async function loadTripsTable() {
    const period = currentPeriod;
    try {
        // 1. Petición con timestamp para forzar al navegador a traer datos nuevos
        const response = await fetch(`/api/trips?limit=10000&order=DESC&_=${new Date().getTime()}${periodQuery('&')}`);
        const trips = await response.json();
        if (period !== currentPeriod) return;
        
        // 2. IMPORTANTE: Destruir la instancia de DataTable si ya existe
        if ($.fn.DataTable.isDataTable('#tripsTable')) {
            $('#tripsTable').DataTable().destroy();
            dataTable = null;
        }
        
        const tbody = document.getElementById('tripsBody');
        tbody.innerHTML = '';
                
        // Actualizar contador de la cabecera (solo si existe el ID) modo seguro
        const tripsCountEl = document.getElementById('tripsCount');
        if (tripsCountEl) {
            tripsCountEl.textContent = `${trips.length} viajes`;
        }
        
        // Actualizar contador total (solo si existe el ID)
        const totalCountEl = document.getElementById('totalCount');
        if (totalCountEl) {
            totalCountEl.textContent = trips.length;
        }
        // --- FIN DEL BLOQUE SEGURO ---
        
        if (trips.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="9" class="text-center py-4">
                        <i class="bi bi-info-circle me-2"></i>
                        ${currentPeriod.from ? 'No hay viajes en este periodo.' : 'No hay viajes registrados. Sube un archivo .db para comenzar.'}
                    </td>
                </tr>
            `;
            updatePageInfo();
            return;
        }
        
        // 3. Crear las filas
        trips.forEach(trip => {
            const startDate = new Date(trip.start_time);
            const endDate = new Date(trip.end_time);
            const orderDate = startDate.getTime(); // Usamos milisegundos para ordenación perfecta
            
            const efficiencyClass = getEfficiencyClass(trip.efficiency);
            const efficiencyBadge = trip.efficiency && trip.efficiency > 0 ? 
                `<span class="badge ${efficiencyClass}">${trip.efficiency.toFixed(2)} km/kWh</span>` :
                '<span class="badge bg-secondary">N/A</span>';
            
            // Lógica de la columna Ruta
            const routeContent = trip.route_name 
                ? `<span class="badge bg-info text-dark">${trip.route_name}</span> 
                   <button class="btn btn-sm p-0 ms-1" onclick="editRoute(${trip.id}, '${trip.route_name}')" title="Editar ruta">
                       <i class="bi bi-pencil text-muted"></i>
                   </button>`
                : `<button class="btn btn-sm btn-outline-secondary opacity-75" onclick="editRoute(${trip.id}, '')">
                       <i class="bi bi-tag"></i> <small>Etiquetar</small>
                   </button>`;

            const row = document.createElement('tr');
            row.className = 'trip-row';
            row.innerHTML = `
                <td data-order="${orderDate}">${formatDate(startDate)}</td>
                <td>${formatTime(startDate)}</td>
                <td>${formatTime(endDate)}</td>
                <td class="bg-light-subtle">${routeContent}</td>
                <td><strong>${trip.trip.toFixed(1)}</strong> km</td>
                <td><strong>${trip.electricity.toFixed(1)}</strong> kWh</td>
                <td>${efficiencyBadge}</td>
                <td>${trip.avg_speed ? trip.avg_speed.toFixed(0) + ' km/h' : 'N/A'}</td>
                <td>
                    <button class="btn btn-sm btn-outline-primary" onclick="showTripDetails(${trip.id})">
                        <i class="bi bi-info-circle"></i>
                    </button>
                </td>
            `;
            tbody.appendChild(row);
        });
        
        // 4. Reinicializar DataTable con TUS ajustes originales
        dataTable = $('#tripsTable').DataTable({
            pageLength: 25,
            lengthMenu: [[10, 25, 50, 100, -1], [10, 25, 50, 100, "Todos"]],
            order: [[0, 'desc']],
            language: {
                "sProcessing": "Procesando...",
                "sLengthMenu": "Mostrar _MENU_ registros",
                "sZeroRecords": "No se encontraron resultados",
                "sEmptyTable": "Ningún dato disponible en esta tabla",
                "sInfo": "Mostrando _START_ a _END_ de _TOTAL_ registros",
                "sInfoEmpty": "Mostrando 0 a 0 de 0 registros",
                "sInfoFiltered": "(filtrado de _MAX_ registros totales)",
                "sSearch": "Buscar:",
                "oPaginate": {
                    "sFirst": "Primero",
                    "sLast": "Último",
                    "sNext": "Siguiente",
                    "sPrevious": "Anterior"
                }
            },
            dom: 'Bfrtip',
            buttons: [
                {
                    extend: 'copy',
                    text: '<i class="bi bi-clipboard me-1"></i> Copiar',
                    className: 'btn btn-byd'
                },
                {
                    extend: 'csv',
                    text: '<i class="bi bi-file-earmark-spreadsheet me-1"></i> CSV',
                    className: 'btn btn-byd',
                    title: 'byd_viajes_' + new Date().toISOString().split('T')[0]
                },
                {
                    extend: 'excel',
                    text: '<i class="bi bi-file-excel me-1"></i> Excel',
                    className: 'btn btn-byd'
                },
                {
                    extend: 'pdf',
                    text: '<i class="bi bi-file-pdf me-1"></i> PDF',
                    className: 'btn btn-byd'
                },
                {
                    extend: 'print',
                    text: '<i class="bi bi-printer me-1"></i> Imprimir',
                    className: 'btn btn-byd'
                }
            ],
            initComplete: function() { updatePageInfo(); },
            drawCallback: function() { updatePageInfo(); }
        });
        
    } catch (error) {
        console.error('Error cargando viajes:', error);
        if (typeof showToast === 'function') showToast('Error cargando viajes', 'error');
    }
}

function changePageSize(size) {
    if (dataTable) {
        if (size === -1) {
            dataTable.page.len(-1).draw();
        } else {
            dataTable.page.len(size).draw();
        }
        updatePageInfo();
        //showToast(`Mostrando: ${size === -1 ? 'todos' : size} registros por página`, 'info');
    }
}

function updatePageInfo() {
    if (!dataTable) return;
    
    // Estos contadores son opcionales: si no están en la página, no hacer nada
    const setText = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    };
    
    const info = dataTable.page.info();
    const total = info.recordsDisplay;
    
    setText('currentRange', total === 0 ? '0-0' : `${info.start + 1}-${info.end}`);
    setText('totalCount', total);
    setText('filterInfo', total !== info.recordsTotal ? `(filtrado de ${info.recordsTotal} total)` : '');
}

async function showTripDetails(tripId) {
    try {
        const response = await fetch(`/api/trips?limit=10000&order=DESC&_=${new Date().getTime()}`);
        const trips = await response.json();
        const trip = trips.find(t => t.id === tripId);
        
        if (!trip) {
            document.getElementById('tripDetails').innerHTML = '<p class="text-danger">Viaje no encontrado</p>';
            return;
        }
        
        const startDate = new Date(trip.start_time);
        const endDate = new Date(trip.end_time);
        const durationHours = (trip.duration / 3600).toFixed(1);
        const cost = (trip.electricity * getElectricityPrice()).toFixed(2);
        
        const detailsHtml = `
            <div class="row">
                <div class="col-md-6">
                    <h6><i class="bi bi-calendar"></i> Información del Viaje</h6>
                    <table class="table table-sm">
                        <tr><td><strong>Fecha:</strong></td><td>${formatDate(startDate)}</td></tr>
                        <tr><td><strong>Hora inicio:</strong></td><td>${formatTime(startDate)}</td></tr>
                        <tr><td><strong>Hora fin:</strong></td><td>${formatTime(endDate)}</td></tr>
                        <tr><td><strong>Duración:</strong></td><td>${durationHours} horas</td></tr>
                    </table>
                </div>
                <div class="col-md-6">
                    <h6><i class="bi bi-graph-up"></i> Métricas</h6>
                    <table class="table table-sm">
                        <tr><td><strong>Distancia:</strong></td><td>${trip.trip.toFixed(1)} km</td></tr>
                        <tr><td><strong>Consumo:</strong></td><td>${trip.electricity.toFixed(1)} kWh</td></tr>
                        <tr><td><strong>Eficiencia:</strong></td><td>${trip.efficiency ? trip.efficiency.toFixed(2) + ' km/kWh' : 'N/A'}</td></tr>
                        <tr><td><strong>Vel. media:</strong></td><td>${trip.avg_speed ? trip.avg_speed.toFixed(0) + ' km/h' : 'N/A'}</td></tr>
                        <tr><td><strong>Coste estimado:</strong></td><td>${cost} €</td></tr>
                    </table>
                </div>
            </div>
            <div class="row mt-3">
                <div class="col-12">
                    <h6><i class="bi bi-calculator"></i> Cálculos Detallados</h6>
                    <div class="alert alert-info">
                        <strong>Consumo por 100km:</strong> ${(trip.electricity / trip.trip * 100).toFixed(1)} kWh/100km<br>
                        <strong>Eficiencia:</strong> ${trip.efficiency ? trip.efficiency.toFixed(2) : 'N/A'} km/kWh<br>
                        <strong>Coste por km:</strong> ${trip.trip > 0 ? (cost / trip.trip).toFixed(3) : '0.000'} €/km
                    </div>
                </div>
            </div>
        `;
        
        document.getElementById('tripDetails').innerHTML = detailsHtml;
        
        const modal = new bootstrap.Modal(document.getElementById('tripModal'));
        modal.show();
        
    } catch (error) {
        console.error('Error cargando detalles:', error);
        showToast('Error cargando detalles del viaje', 'error');
    }
}

// ===== CONSUMO =====
// Quita el gráfico anterior antes de poner un mensaje en su lugar
function showChartMessage(id, html) {
    Plotly.purge(id);
    document.getElementById(id).innerHTML = html;
}

// Quita el mensaje, si lo hay, antes de dibujar
function drawChart(id, data, layout) {
    const el = document.getElementById(id);
    if (!el.data) el.innerHTML = '';
    Plotly.newPlot(id, data, layout, { responsive: true });
}

async function loadMonthlyChart() {
    const period = currentPeriod;
    try {
        const response = await fetch('/api/monthly' + periodQuery('?'));
        const monthlyData = await response.json();
        if (period !== currentPeriod) return;
        
        if (monthlyData.length === 0) {
            showChartMessage('monthlyChart', '<p class="text-center text-muted py-5">No hay datos mensuales disponibles</p>');
            return;
        }
        
        const months = monthlyData.map(m => m.month).reverse();
        const consumption = monthlyData.map(m => m.total_consumption).reverse();
        const distance = monthlyData.map(m => m.total_distance).reverse();
        
        const trace1 = {
            x: months,
            y: consumption,
            name: 'Consumo (kWh)',
            type: 'bar',
            marker: { color: 'rgba(58, 71, 80, 0.6)' }
        };
        
        const trace2 = {
            x: months,
            y: distance,
            name: 'Distancia (km)',
            type: 'scatter',
            mode: 'lines+markers',
            yaxis: 'y2',
            line: { color: 'rgba(220, 53, 69, 0.8)' }
        };
        
        const layout = {
            title: 'Consumo y Distancia Mensual',
            xaxis: { type: 'category' },
            yaxis: { title: 'Consumo (kWh)' },
            yaxis2: {
                title: 'Distancia (km)',
                overlaying: 'y',
                side: 'right'
            },
            showlegend: true,
            legend: { x: 0, y: 1.2 }
        };
        
        drawChart('monthlyChart', [trace1, trace2], layout);
    } catch (error) {
        console.error('Error cargando gráfico mensual:', error);
    }
}

async function loadDistanceChart() {
    try {
        if (!allStats || !allStats.by_distance || allStats.by_distance.length === 0) {
            showChartMessage('distanceChart', '<p class="text-center text-muted py-5">No hay datos por distancia</p>');
            return;
        }
        
        // ORDENAR: Cortos, Medios, Largos
        const distanceData = [...allStats.by_distance];
        
        const orderMap = {
            'Cortos (<5km)': 1,
            'Medios (5-20km)': 2, 
            'Largos (>20km)': 3
        };
        
        // Ordenar según el orden deseado
        distanceData.sort((a, b) => {
            const orderA = orderMap[a[0]] || 4;
            const orderB = orderMap[b[0]] || 4;
            return orderA - orderB;
        });
        
        // Extraer datos ya ordenados
        const categories = distanceData.map(d => d[0]);
        const counts = distanceData.map(d => d[1]);
        
        const data = [{
            values: counts,
            labels: categories,
            type: 'pie',
            hole: .4,
            marker: {
                colors: ['#1e3c72', '#2a5298', '#5a9fff']
            }
        }];
        
        const layout = {
            title: 'Distribución por Distancia',
            showlegend: true
        };
        
        drawChart('distanceChart', data, layout);
    } catch (error) {
        console.error('Error cargando gráfico de distancia:', error);
    }
}

async function loadEfficiencyChart() {
    try {
        if (!allStats || !allStats.by_distance || allStats.by_distance.length === 0) {
            showChartMessage('efficiencyChart', '<p class="text-center text-muted py-5">No hay datos de eficiencia</p>');
            return;
        }
        
        // ORDENAR igual que en loadDistanceChart
        const efficiencyData = [...allStats.by_distance];
        const orderMap = {
            'Cortos (<5km)': 1,
            'Medios (5-20km)': 2, 
            'Largos (>20km)': 3
        };
        
        efficiencyData.sort((a, b) => {
            const orderA = orderMap[a[0]] || 4;
            const orderB = orderMap[b[0]] || 4;
            return orderA - orderB;
        });
        
        const categories = efficiencyData.map(d => d[0]);
        const consumption = efficiencyData.map(d => d[2] ? 100 / d[2] : 0);
        
        const data = [{
            x: categories,
            y: consumption,
            text: consumption.map(v => v.toFixed(1)),
            textposition: 'outside',
            cliponaxis: false,
            customdata: efficiencyData.map(d => d[1]),
            hovertemplate: '%{x}<br><b>%{y:.1f} kWh/100 km</b><br>%{customdata} viajes<extra></extra>',
            type: 'bar',
            marker: { color: '#2a5298' }
        }];
        
        const layout = {
            xaxis: { type: 'category' },
            yaxis: { title: 'kWh/100 km', gridcolor: 'rgba(0,0,0,0.08)' },
            margin: { t: 30, r: 20 },
            bargap: 0.35
        };
        
        drawChart('efficiencyChart', data, layout);
    } catch (error) {
        console.error('Error cargando gráfico de eficiencia:', error);
    }
}

// Consumo según la velocidad media de los viajes
function loadSpeedChart() {
    const speeds = allStats?.by_speed || [];
    if (speeds.length === 0) {
        showChartMessage('speedChart', '<p class="text-center text-muted py-5">No hay datos por velocidad</p>');
        return;
    }
    
    const data = [{
        x: speeds.map(s => s.speed),
        y: speeds.map(s => s.kwh_100km),
        text: speeds.map(s => s.kwh_100km.toFixed(1)),
        textposition: 'outside',
        cliponaxis: false,
        customdata: speeds.map(s => [s.trip_count, s.total_distance]),
        hovertemplate: '%{x} km/h<br><b>%{y:.1f} kWh/100 km</b><br>%{customdata[0]} viajes · %{customdata[1]:.0f} km<extra></extra>',
        type: 'bar',
        marker: { color: '#2a5298' }
    }];
    
    const layout = {
        xaxis: { type: 'category', title: 'Velocidad media del viaje (km/h)' },
        yaxis: { title: 'kWh/100 km', gridcolor: 'rgba(0,0,0,0.08)' },
        margin: { t: 30, r: 20 },
        bargap: 0.35
    };
    
    drawChart('speedChart', data, layout);
}

// Evolución del consumo: siempre con todo el historial
async function loadTrendChart() {
    try {
        const response = await fetch('/api/monthly');
        const months = (await response.json()).filter(m => m.avg_efficiency > 0).reverse();
        if (months.length === 0) {
            showChartMessage('trendChart', '<p class="text-center text-muted py-5">No hay datos mensuales disponibles</p>');
            return;
        }
        
        const names = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
        const labels = months.map(m => `${names[Number(m.month.slice(5)) - 1]} ${m.month.slice(2, 4)}`);
        const values = months.map(m => 100 / m.avg_efficiency);
        const min = Math.min(...values);
        const max = Math.max(...values);
        
        const data = [{
            x: labels,
            y: values,
            // Solo se rotulan el mejor y el peor mes; el resto, al pasar el ratón
            text: values.map(v => v === min || v === max ? v.toFixed(1) : ''),
            textposition: values.map(v => v === min ? 'bottom center' : 'top center'),
            cliponaxis: false,
            customdata: months.map(m => [m.trip_count, m.total_distance]),
            hovertemplate: '%{x}<br><b>%{y:.1f} kWh/100 km</b><br>%{customdata[0]} viajes · %{customdata[1]:.0f} km<extra></extra>',
            type: 'scatter',
            mode: 'lines+markers+text',
            line: { color: '#2a5298', width: 2 },
            marker: { color: '#2a5298', size: 8 }
        }];
        
        const layout = {
            xaxis: { type: 'category', showgrid: false },
            yaxis: { title: 'kWh/100 km', range: [min - 1.5, max + 1.5], gridcolor: 'rgba(0,0,0,0.08)', zeroline: false },
            margin: { t: 20, r: 20 },
            hovermode: 'closest'
        };
        
        drawChart('trendChart', data, layout);
    } catch (error) {
        console.error('Error cargando evolución del consumo:', error);
    }
}

// Trayectos habituales: siempre con todo el historial
async function loadUsualTrips() {
    const body = document.getElementById('usualTripsBody');
    try {
        const response = await fetch('/api/usual_trips');
        const trips = await response.json();
        if (trips.length === 0) {
            body.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">Todavía no hay distancias que se repitan lo suficiente.</td></tr>';
            return;
        }
        
        const value = v => v ? v.toFixed(1) : '<span class="text-muted">—</span>';
        body.innerHTML = trips.map(t => `
            <tr>
                <td><strong>${t.distance} km</strong></td>
                <td>${t.trip_count}</td>
                <td>${value(t.seasons.winter)}</td>
                <td>${value(t.seasons.spring)}</td>
                <td>${value(t.seasons.summer)}</td>
                <td>${value(t.seasons.autumn)}</td>
                <td><strong>${value(t.kwh_100km)}</strong></td>
            </tr>
        `).join('');
    } catch (error) {
        console.error('Error cargando trayectos habituales:', error);
    }
}

function loadDetailedStats() {
    if (!allStats || !allStats.general) return;
    
    const general = allStats.general;
    const daily = allStats.daily;
    const statsHtml = `
        <div class="col-md-3">
            <div class="card">
                <div class="card-body text-center">
                    <h6><i class="bi bi-speedometer"></i> Velocidad Media</h6>
                    <h3>${general.avg_speed ? general.avg_speed.toFixed(0) : '0'}</h3>
                    <p class="text-muted">km/h</p>
                </div>
            </div>
        </div>
        <div class="col-md-3">
            <div class="card">
                <div class="card-body text-center">
                    <h6><i class="bi bi-calendar-day"></i> Día Normal</h6>
                    <h3>${daily.median.toFixed(0)}</h3>
                    <p class="text-muted">km (en ${daily.days} días)</p>
                </div>
            </div>
        </div>
        <div class="col-md-3">
            <div class="card">
                <div class="card-body text-center">
                    <h6><i class="bi bi-signpost-2"></i> Día Más Largo</h6>
                    <h3>${daily.longest.toFixed(0)}</h3>
                    <p class="text-muted">km${daily.longest_day ? ` (${formatDay(daily.longest_day)})` : ''}</p>
                </div>
            </div>
        </div>
        <div class="col-md-3">
            <div class="card">
                <div class="card-body text-center">
                    <h6><i class="bi bi-calculator"></i> Coste Estimado</h6>
                    <h3>${((general.total_consumption || 0) * getElectricityPrice()).toFixed(1)}</h3>
                    <p class="text-muted">€ (${getElectricityPrice()} €/kWh)</p>
                </div>
            </div>
        </div>
    `;
    
    document.getElementById('detailedStats').innerHTML = statsHtml;
}

// ===== SUBIDA DE ARCHIVOS =====
function setupUpload() {
    const dropArea = document.getElementById('dropArea');
    const fileInput = document.getElementById('fileInput');
    
    // VERIFICACIÓN CRÍTICA: Evitar que esta función interfiera con el área de backup
    if (dropArea && (dropArea.id === 'backupUploadArea' || dropArea.classList.contains('backup-upload-area'))) {        
        return; // Este es el área de backup, no lo manejamos aquí
    }
    
    if (!dropArea || !fileInput) {
        console.error('❌ No se pudo encontrar el área de upload o el input');
        return;
    }
    
    // Click en el área de drop
    dropArea.addEventListener('click', function(e) {
        console.log('🖱️ Click en área de upload .db');
        if (!isUploading) {
            fileInput.click();
        }
    });
    
    // Cuando se selecciona un archivo
    fileInput.addEventListener('change', function(e) {
        console.log('📄 Archivo .db seleccionado:', this.files[0]?.name);
        if (this.files && this.files[0]) {
            handleFiles(this.files);
        }
    });
    
    // Prevenir comportamientos por defecto en drag
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        dropArea.addEventListener(eventName, preventDefaults, false);
        document.body.addEventListener(eventName, preventDefaults, false);
    });
    
    function preventDefaults(e) {
        e.preventDefault();
        e.stopPropagation();
    }
    
    // Efectos visuales al drag
    ['dragenter', 'dragover'].forEach(eventName => {
        dropArea.addEventListener(eventName, () => {
            if (!isUploading) {
                dropArea.classList.add('dragover');
            }
        }, false);
    });
    
    ['dragleave', 'drop'].forEach(eventName => {
        dropArea.addEventListener(eventName, () => {
            dropArea.classList.remove('dragover');
        }, false);
    });
    
    // Manejar drop
    dropArea.addEventListener('drop', handleDrop, false);
    
    function handleDrop(e) {
        const dt = e.dataTransfer;
        const files = dt.files;
        if (files && files.length > 0) {
            handleFiles(files);
        }
    }
}

function handleFiles(files) {
    if (!files || files.length === 0) return;
    
    const file = files[0];
    if (!file.name.endsWith('.db')) {
        showUploadResult('<div class="alert alert-danger">Solo se permiten archivos .db</div>', 'error');
        document.getElementById('fileInput').value = '';
        return;
    }
    
    uploadFile(file);
}

async function uploadFile(file) {
    if (isUploading) {
        showUploadResult('<div class="alert alert-warning">Ya hay una subida en progreso</div>', 'warning');
        document.getElementById('fileInput').value = '';
        return;
    }
    
    isUploading = true;
    
    const formData = new FormData();
    formData.append('file', file);
    
    const progressBar = document.getElementById('uploadProgress');
    const resultDiv = document.getElementById('uploadResult');
    
    progressBar.classList.remove('d-none');
    progressBar.querySelector('.progress-bar').style.width = '0%';
    resultDiv.innerHTML = '<div class="alert alert-info">Procesando archivo...</div>';
    
    try {
        const response = await fetch('/api/upload', {
            method: 'POST',
            body: formData
        });
        
        const result = await response.json();
        
        if (result.status === 'success') {
            showUploadResult(
                `<div class="alert alert-success">
                    <h5><i class="bi bi-check-circle"></i> ¡Archivo procesado!</h5>
                    <p>${result.message}</p>
                    <p><strong>Viajes añadidos:</strong> ${result.trips_added}</p>
                    <p><strong>Duplicados ignorados:</strong> ${result.trips_skipped || 0}</p>
                    <p><strong>Total en archivo:</strong> ${result.total_in_file}</p>
                    <p class="mt-2"><i class="bi bi-arrow-clockwise"></i> Actualizando datos...</p>
                </div>`,
                'success'
            );
            
            progressBar.querySelector('.progress-bar').style.width = '100%';
            
            setTimeout(() => {
                progressBar.classList.add('d-none');
                
                resultDiv.innerHTML = `
                    <div class="alert alert-info">
                        <h5><i class="bi bi-arrow-clockwise"></i> Actualizando datos...</h5>
                        <p>Recuperando nueva información...</p>
                        <div class="spinner-border spinner-border-sm" role="status">
                            <span class="visually-hidden">Cargando...</span>
                        </div>
                    </div>
                `;
                
                reloadAllData();
                
                setTimeout(() => {
                    showUploadResult(
                        `<div class="alert alert-success">
                            <h5><i class="bi bi-check-circle"></i> ¡Completado!</h5>
                            <p>${result.trips_added} nuevos viajes añadidos correctamente.</p>
                            <p>Los datos se han actualizado automáticamente.</p>
                        </div>`,
                        'success'
                    );
                    
                    document.getElementById('trips').scrollIntoView({
                        behavior: 'smooth'
                    });
                    
                    showToast(`${result.trips_added} nuevos viajes añadidos`, 'success');
                }, 1500);
                
            }, 800);
            
        } else if (result.status === 'skipped') {
            showUploadResult(
                `<div class="alert alert-info">
                    <h5><i class="bi bi-info-circle"></i> Archivo ya procesado</h5>
                    <p>${result.message}</p>
                </div>`,
                'info'
            );
            progressBar.classList.add('d-none');
        } else {
            showUploadResult(
                `<div class="alert alert-danger">
                    <h5><i class="bi bi-exclamation-triangle"></i> Error</h5>
                    <p>${result.message || result.error}</p>
                </div>`,
                'error'
            );
            progressBar.classList.add('d-none');
        }
        
    } catch (error) {
        showUploadResult(
            `<div class="alert alert-danger">
                <h5><i class="bi bi-exclamation-triangle"></i> Error de conexión</h5>
                <p>${error.message}</p>
            </div>`,
            'error'
        );
        progressBar.classList.add('d-none');
    } finally {
        document.getElementById('fileInput').value = '';
        isUploading = false;
    }
}

async function reloadAllData() {
    try {
        // 1. Mostrar indicador de carga en estadísticas
        const statCards = document.querySelectorAll('.stat-value');
        statCards.forEach(card => {
            card.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
        });
        
        // 2. Recargar estadísticas del dashboard
        await loadDashboardStats();
        console.log("✅ Dashboard actualizado");
        
        // 3. Recargar tabla de viajes
        await loadTripsTable();
        console.log("✅ Tabla de viajes actualizada");
        
        // 4. Actualizar estado de la BD
        setTimeout(async () => {
            await checkDatabaseStatus();
            console.log("✅ Estado de BD actualizado");
        }, 800);
        
    } catch (error) {
        console.error("❌ Error recargando datos:", error);
        showToast("Error recargando datos", "error");
    }
}

function showUploadResult(message, type) {
    const resultDiv = document.getElementById('uploadResult');
    resultDiv.innerHTML = message;
}

async function checkDatabaseStatus() {
    try {
        const response = await fetch('/api/db_status');
        const status = await response.json();
        
        document.getElementById('dbTripCount').textContent = status.total_trips;
        document.getElementById('dbFileCount').textContent = status.unique_files;
        
    } catch (error) {
        console.error('Error verificando estado:', error);
    }
}

// ===== SISTEMA DE BACKUP =====
async function updateSystemInfo() {
    try {
        const response = await fetch('/api/system/status');
        const status = await response.json();
        
        if (status.database) {
            document.getElementById('currentTripCount').textContent = status.database.total_trips;
            document.getElementById('currentFileCount').textContent = status.database.total_files;
            document.getElementById('currentDbSize').textContent = status.database.size_mb + ' MB';
        }
        
    } catch (error) {
        console.error('Error actualizando información del sistema:', error);
    }
}

async function exportBackup() {
    try {
        const exportBtn = document.getElementById('exportBtn');
        const originalText = exportBtn.innerHTML;
        
        // Mostrar loading
        exportBtn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Generando backup...';
        exportBtn.disabled = true;
        
        // Llamar a la API de exportación
        const response = await fetch('/api/backup/export');
        
        if (!response.ok) {
            throw new Error('Error en la exportación');
        }
        
        // Crear blob y descargar
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        
        // Obtener nombre del archivo del header o generar uno
        const contentDisposition = response.headers.get('content-disposition');
        let filename = 'BYD_Backup.backup';
        
        if (contentDisposition) {
            const filenameMatch = contentDisposition.match(/filename="?(.+)"?/);
            if (filenameMatch && filenameMatch[1]) {
                filename = filenameMatch[1];
            }
        }
        
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        
        // Mostrar mensaje de éxito
        showToast('Backup exportado correctamente', 'success');
        
        // Actualizar información
        setTimeout(updateSystemInfo, 1000);
        
    } catch (error) {
        console.error('Error exportando backup:', error);
        showToast('Error exportando backup: ' + error.message, 'error');
    } finally {
        // Restaurar botón
        const exportBtn = document.getElementById('exportBtn');
        exportBtn.innerHTML = '<i class="bi bi-download"></i> Exportar Backup';
        exportBtn.disabled = false;
    }
}

function setupBackupUpload() {
    const backupFileInput = document.getElementById('backupFileInput');
    const backupUploadArea = document.getElementById('backupUploadArea');
    
    if (!backupFileInput || !backupUploadArea) {
        console.error('Error: Elementos de backup no encontrados');
        return;
    }
    
    // Click en área de backup
    backupUploadArea.addEventListener('click', function(e) {
        // Ignorar clicks directamente en el input para evitar doble disparo
        if (e.target.id === 'backupFileInput' || e.target.tagName === 'INPUT') {
            return;
        }
        
        e.preventDefault();
        e.stopPropagation();
        backupFileInput.click();
    });
    
    // Listener para cuando se selecciona archivo
    backupFileInput.addEventListener('change', async function(e) {
        if (this.files && this.files.length > 0) {
            const file = this.files[0];
            
            if (file.name.endsWith('.backup')) {
                await handleBackupFile(file);
            } else {
                showToast('Solo se permiten archivos .backup', 'error');
            }
            
            this.value = '';
        }
    });
    
    // Drag & Drop - Prevenir defaults
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        backupUploadArea.addEventListener(eventName, function(e) {
            e.preventDefault();
            e.stopPropagation();
        }, false);
    });
    
    // Efectos visuales drag
    ['dragenter', 'dragover'].forEach(eventName => {
        backupUploadArea.addEventListener(eventName, () => {
            backupUploadArea.classList.add('dragover');
        }, false);
    });
    
    ['dragleave', 'drop'].forEach(eventName => {
        backupUploadArea.addEventListener(eventName, () => {
            backupUploadArea.classList.remove('dragover');
        }, false);
    });
    
    // Manejar drop
    backupUploadArea.addEventListener('drop', async function(e) {
        const files = e.dataTransfer.files;
        
        if (files && files.length > 0) {
            const file = files[0];
            
            if (file.name.endsWith('.backup')) {
                await handleBackupFile(file);
            } else {
                showToast('Solo se permiten archivos .backup', 'error');
            }
        }
    }, false);
}

async function handleBackupFile(file) {
    try {
        // Validar extensión
        if (!file.name.endsWith('.backup')) {
            showToast('Solo se permiten archivos .backup', 'error');
            return;
        }
        
        // Mostrar loading
        const backupPreview = document.getElementById('backupPreview');
        backupPreview.innerHTML = `
            <div class="text-center py-3">
                <div class="spinner-border spinner-border-sm text-primary" role="status">
                    <span class="visually-hidden">Analizando...</span>
                </div>
                <span class="ms-2">Analizando backup...</span>
            </div>
        `;
        backupPreview.classList.remove('d-none');
        
        // Crear FormData
        const formData = new FormData();
        formData.append('file', file);
        
        // Obtener información del backup
        const response = await fetch('/api/backup/info', {
            method: 'POST',
            body: formData
        });
        
        const result = await response.json();
        
        if (result.status === 'success') {
            currentBackupFile = file;
            backupFileInfo = result.backup_info;
            
            // Mostrar información
            backupPreview.innerHTML = `
                <div class="alert alert-info">
                    <h6><i class="bi bi-file-earmark-check"></i> Información del Backup</h6>
                    <div class="small">
                        <div><strong>Archivo:</strong> ${file.name}</div>
                        <div><strong>Tamaño:</strong> ${(file.size / (1024 * 1024)).toFixed(2)} MB</div>
                        <div><strong>Viajes:</strong> <span id="backupTripCount">${result.backup_info.total_trips || 0}</span></div>
                        <div><strong>Archivos:</strong> <span id="backupFileCount">${result.backup_info.total_files || 0}</span></div>
                        <div><strong>Creado:</strong> <span id="backupCreatedAt">${formatBackupDate(result.backup_info.created_at)}</span></div>
                        <div><strong>Versión:</strong> <span id="backupVersion">${result.backup_info.version || '1.0'}</span></div>
                        ${result.backup_info.first_trip && result.backup_info.first_trip !== 'N/A' ? 
                            `<div><strong>Primer viaje:</strong> ${formatBackupDate(result.backup_info.first_trip)}</div>` : ''}
                        ${result.backup_info.last_trip && result.backup_info.last_trip !== 'N/A' ? 
                            `<div><strong>Último viaje:</strong> ${formatBackupDate(result.backup_info.last_trip)}</div>` : ''}
                    </div>
                </div>
            `;
            
            // Mostrar botón de importar
            document.getElementById('importBtn').classList.remove('d-none');
            
            showToast('Backup válido detectado', 'success');
            
        } else {
            throw new Error(result.error || 'Error analizando backup');
        }
        
    } catch (error) {
        console.error('Error procesando backup:', error);
        document.getElementById('backupPreview').innerHTML = `
            <div class="alert alert-danger">
                <i class="bi bi-exclamation-triangle"></i> Error: ${error.message}
            </div>
        `;
        showToast('Error analizando backup', 'error');
        currentBackupFile = null;
        backupFileInfo = null;
        document.getElementById('importBtn').classList.add('d-none');
    }
}

async function importBackup() {
    try {
        if (!currentBackupFile) {
            showToast('No hay archivo de backup seleccionado', 'error');
            return;
        }
        
        // Confirmación de usuario (IMPORTANTE: reemplazará datos)
        const result = await Swal.fire({
            title: '¿Estás seguro?',
            html: `
                <div class="text-start">
                    <p><strong>¡Esta acción reemplazará TODOS los datos actuales!</strong></p>
                    <div class="alert alert-warning small">
                        <i class="bi bi-exclamation-triangle"></i>
                        <strong>Atención:</strong> Todos los viajes y datos actuales serán reemplazados por los del backup.
                    </div>
                    <div class="small">
                        <div><strong>Backup a restaurar:</strong> ${currentBackupFile.name}</div>
                        <div><strong>Viajes en backup:</strong> ${backupFileInfo.total_trips || 0}</div>
                        <div><strong>Fecha creación:</strong> ${formatBackupDate(backupFileInfo.created_at)}</div>
                    </div>
                </div>
            `,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#d33',
            cancelButtonColor: '#3085d6',
            confirmButtonText: 'Sí, restaurar',
            cancelButtonText: 'Cancelar'
        });
        
        if (!result.isConfirmed) {
            return;
        }
        
        // Mostrar loading
        const importBtn = document.getElementById('importBtn');
        const originalText = importBtn.innerHTML;
        importBtn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Restaurando...';
        importBtn.disabled = true;
        
        // Subir archivo para restaurar
        const formData = new FormData();
        formData.append('file', currentBackupFile);
        
        const response = await fetch('/api/backup/import', {
            method: 'POST',
            body: formData
        });
        
        const resultData = await response.json();
        
        if (response.ok) {
            // Éxito
            showToast('Backup restaurado correctamente', 'success');
            
            // Limpiar vista
            document.getElementById('backupPreview').classList.add('d-none');
            document.getElementById('importBtn').classList.add('d-none');
            document.getElementById('backupFileInput').value = '';
            currentBackupFile = null;
            backupFileInfo = null;
            
            // Recargar TODOS los datos
            setTimeout(async () => {
                await reloadAllData();
                await updateSystemInfo();
                await checkDatabaseStatus();
                
                // Mostrar resumen
                Swal.fire({
                    title: '¡Restauración completada!',
                    html: `
                        <div class="text-start">
                            <div class="alert alert-success">
                                <i class="bi bi-check-circle"></i> Backup restaurado correctamente
                            </div>
                            <div class="small">
                                <div><strong>Viajes restaurados:</strong> ${resultData.backup_info?.total_trips || 0}</div>
                                <div><strong>Archivos restaurados:</strong> ${resultData.backup_info?.total_files || 0}</div>
                                <div><strong>Fecha del backup:</strong> ${formatBackupDate(resultData.backup_info?.created_at)}</div>
                            </div>
                        </div>
                    `,
                    icon: 'success'
                });
            }, 1000);
            
        } else {
            throw new Error(resultData.error || 'Error restaurando backup');
        }
        
    } catch (error) {
        console.error('Error importando backup:', error);
        showToast('Error restaurando backup: ' + error.message, 'error');
    }
}

function formatBackupDate(dateString) {
    try {
        if (!dateString || dateString === 'N/A') return 'N/A';
        
        const date = new Date(dateString);
        return date.toLocaleDateString('es-ES', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    } catch (e) {
        return dateString;
    }
}

function initializeBackupSystem() {   
    // Configurar upload de backup
    setupBackupUpload();
    
    // Actualizar información del sistema
    updateSystemInfo();
    
    // Actualizar cada 2 minutos
    setInterval(updateSystemInfo, 120000);
}

// ===== COMPARATIVA DE COSTES Y EMISIONES =====
async function loadEnergyComparison() {
    try {
        const response = await fetch('/api/energy_costs');
        currentEnergyData = await response.json();
        customCalculation = currentEnergyData.custom_calculation || false;
        updateEnergyComparisonUI();
    } catch (error) {
        console.error('Error cargando comparativa:', error);
    }
}

function updateEnergyComparisonUI() {
    if (!currentEnergyData) return;
    
    const d = currentEnergyData;
    
    // Costes
    document.getElementById('costElectric').textContent = d.costs.electric.toFixed(2) + ' €';
    document.getElementById('costElectricDetails').textContent = 
        d.totals.consumption_kwh.toFixed(1) + ' kWh × ' + d.prices.electricity.toFixed(2) + ' €/kWh';
    
    document.getElementById('costGasoline').textContent = d.costs.gasoline.toFixed(2) + ' €';
    document.getElementById('costGasolineDetails').textContent = 
        d.totals.distance_km.toFixed(1) + ' km × ' + d.consumptions.gasoline_l_100km + ' L/100km';
    
    document.getElementById('costDiesel').textContent = d.costs.diesel.toFixed(2) + ' €';
    document.getElementById('costDieselDetails').textContent = 
        d.totals.distance_km.toFixed(1) + ' km × ' + d.consumptions.diesel_l_100km + ' L/100km';
    
    // Ahorros
    document.getElementById('savingsGasolineAmount').textContent = d.savings.vs_gasoline.amount.toFixed(2) + ' €';
    document.getElementById('savingsGasolinePct').textContent = d.savings.vs_gasoline.percentage.toFixed(1) + '%';
    document.getElementById('savingsDieselAmount').textContent = d.savings.vs_diesel.amount.toFixed(2) + ' €';
    document.getElementById('savingsDieselPct').textContent = d.savings.vs_diesel.percentage.toFixed(1) + '%';
    
    // Emisiones
    document.getElementById('emissionsGasoline').textContent = d.emissions.gasoline_kg.toFixed(1) + ' kg';
    document.getElementById('emissionsDiesel').textContent = d.emissions.diesel_kg.toFixed(1) + ' kg';
    
    // Configuración actual
    document.getElementById('currentElectricityPrice').textContent = d.prices.electricity.toFixed(2);
    document.getElementById('currentGasolinePrice').textContent = d.prices.gasoline.toFixed(2);
    document.getElementById('currentDieselPrice').textContent = d.prices.diesel.toFixed(2);
    document.getElementById('currentGasolineConsumption').textContent = d.consumptions.gasoline_l_100km;
    document.getElementById('currentDieselConsumption').textContent = d.consumptions.diesel_l_100km;
    document.getElementById('currentCo2Gasoline').textContent = d.emissions_factors.gasoline_g_km;
    document.getElementById('currentCo2Diesel').textContent = d.emissions_factors.diesel_g_km;
    document.getElementById('totalDistance').textContent = d.totals.distance_km.toFixed(1);
    document.getElementById('totalConsumption').textContent = d.totals.consumption_kwh.toFixed(1);
    
    // Indicador de cálculo personalizado
    const configAlert = document.querySelector('.alert.alert-info');
    if (configAlert) {
        if (customCalculation) {
            configAlert.classList.remove('alert-info');
            configAlert.classList.add('alert-warning');
            configAlert.innerHTML = `
                <i class="bi bi-exclamation-triangle"></i>
                <strong>Cálculo personalizado activo</strong> - 
                Usando valores personalizados. 
                <button class="btn btn-sm btn-outline-secondary ms-2" onclick="resetToDefaults()">
                    Volver a valores por defecto
                </button>
            `;
        } else {
            configAlert.classList.remove('alert-warning');
            configAlert.classList.add('alert-info');
            configAlert.innerHTML = `
                <div class="row small">
                    <div class="col-md-3">
                        <strong>Precios actuales:</strong><br>
                        Electricidad: <span id="currentElectricityPrice">${d.prices.electricity.toFixed(2)}</span> €/kWh<br>
                        Gasolina: <span id="currentGasolinePrice">${d.prices.gasoline.toFixed(2)}</span> €/L<br>
                        Diésel: <span id="currentDieselPrice">${d.prices.diesel.toFixed(2)}</span> €/L
                    </div>
                    <div class="col-md-3">
                        <strong>Consumos referencia:</strong><br>
                        Gasolina: <span id="currentGasolineConsumption">${d.consumptions.gasoline_l_100km}</span> L/100km<br>
                        Diésel: <span id="currentDieselConsumption">${d.consumptions.diesel_l_100km}</span> L/100km
                    </div>
                    <div class="col-md-3">
                        <strong>Emisiones referencia:</strong><br>
                        Gasolina: <span id="currentCo2Gasoline">${d.emissions_factors.gasoline_g_km}</span> g/km<br>
                        Diésel: <span id="currentCo2Diesel">${d.emissions_factors.diesel_g_km}</span> g/km
                    </div>
                    <div class="col-md-3">
                        <strong>Totales:</strong><br>
                        Distancia: <span id="totalDistance">${d.totals.distance_km.toFixed(1)}</span> km<br>
                        Consumo: <span id="totalConsumption">${d.totals.consumption_kwh.toFixed(1)}</span> kWh
                    </div>
                </div>
            `;
        }
    }
    
    // Crear gráficos
    createSavingsChart();
    createEmissionsChart();
}

function createSavingsChart() {
    if (!currentEnergyData) return;
    
    const d = currentEnergyData;
    
    const trace1 = {
        x: ['BYD Eléctrico', 'Gasolina', 'Diésel'],
        y: [d.costs.electric, d.costs.gasoline, d.costs.diesel],
        type: 'bar',
        marker: {
            color: ['#1e3c72', '#dc3545', '#0d6efd']
        },
        text: [d.costs.electric.toFixed(2) + '€', d.costs.gasoline.toFixed(2) + '€', d.costs.diesel.toFixed(2) + '€'],
        textposition: 'auto',
        name: 'Coste Total'
    };
    
    const layout = {
        title: 'Comparativa de Costes',
        yaxis: { title: 'Coste (€)' },
        showlegend: false
    };
    
    Plotly.newPlot('savingsChart', [trace1], layout);
}

function createEmissionsChart() {
    if (!currentEnergyData) return;
    
    const d = currentEnergyData;
    
    const trace1 = {
        x: ['Gasolina', 'Diésel'],
        y: [d.emissions.gasoline_kg, d.emissions.diesel_kg],
        type: 'bar',
        marker: {
            color: ['#dc3545', '#0d6efd']
        },
        text: [d.emissions.gasoline_kg.toFixed(1) + ' kg', d.emissions.diesel_kg.toFixed(1) + ' kg'],
        textposition: 'auto',
        name: 'Emisiones CO₂'
    };
    
    const layout = {
        title: 'Emisiones CO₂ Evitadas',
        yaxis: { title: 'CO₂ (kg)' },
        showlegend: false
    };
    
    Plotly.newPlot('emissionsChart', [trace1], layout);
}

async function calculateWithCustomValues() {
    try {
        // Obtener valores del formulario
        const useAllDates = document.getElementById('useAllDates').checked;
        const dateFrom = document.getElementById('dateFrom').value;
        const dateTo = document.getElementById('dateTo').value;
        
        const data = {
            electricity_price: parseFloat(document.getElementById('customElectricityPrice').value),
            gasoline_price: parseFloat(document.getElementById('customGasolinePrice').value),
            diesel_price: parseFloat(document.getElementById('customDieselPrice').value),
            gasoline_consumption: parseFloat(document.getElementById('customGasolineConsumption').value),
            diesel_consumption: parseFloat(document.getElementById('customDieselConsumption').value),
            co2_gasoline: parseFloat(document.getElementById('customCo2Gasoline').value),
            co2_diesel: parseFloat(document.getElementById('customCo2Diesel').value),
            date_from: useAllDates ? null : dateFrom,
            date_to: useAllDates ? null : dateTo
        };
        
        // Validar
        for (const [key, value] of Object.entries(data)) {
            if (key.startsWith('date_')) continue; // Ignorar fechas
            if (isNaN(value) || value < 0) {
                throw new Error(`Valor inválido para ${key}: ${value}`);
            }
        }
        
        // Validar fechas si se usan
        if (!useAllDates) {
            if (!dateFrom || !dateTo) {
                throw new Error('Debes especificar ambas fechas');
            }
            if (new Date(dateFrom) > new Date(dateTo)) {
                throw new Error('La fecha "Desde" no puede ser mayor que "Hasta"');
            }
        }
        
        // Mostrar loading
        showToast('Calculando con valores personalizados...', 'info');
        
        // Llamar a la API
        const response = await fetch('/api/energy_costs', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(data)
        });
        
        if (!response.ok) {
            throw new Error('Error en la API');
        }
        
        currentEnergyData = await response.json();
        customCalculation = true;
        
        // Actualizar UI
        updateEnergyComparisonUI();
        
        // Cerrar modal
        const modal = bootstrap.Modal.getInstance(document.getElementById('costCalculatorModal'));
        modal.hide();
        
        showToast('Cálculo personalizado aplicado', 'success');
        
    } catch (error) {
        console.error('Error en cálculo personalizado:', error);
        showToast('Error: ' + error.message, 'error');
    }
}

async function resetToDefaults() {
    try {
        customCalculation = false;
        await loadEnergyComparison();
        showToast('Valores por defecto restablecidos', 'success');
    } catch (error) {
        console.error('Error restableciendo valores:', error);
        showToast('Error restableciendo valores', 'error');
    }
}

function initializeEnergyComparison() {
    // Cargar datos iniciales
    loadEnergyComparison();
    
    // Establecer fechas por defecto (últimos 30 días)
    const today = new Date();
    const lastMonth = new Date();
    lastMonth.setDate(today.getDate() - 30);
    
    document.getElementById('dateFrom').value = lastMonth.toISOString().split('T')[0];
    document.getElementById('dateTo').value = today.toISOString().split('T')[0];
    
    // Actualizar cada 60 segundos
    setInterval(loadEnergyComparison, 60000);
}

// ===== FUNCIONES UTILITARIAS =====
function formatDate(date) {
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
}

function formatTime(date) {
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
}

function getEfficiencyClass(efficiency) {
    if (!efficiency) return 'bg-secondary';
    if (efficiency > 6) return 'efficiency-excellent';
    if (efficiency > 5) return 'efficiency-good';
    if (efficiency > 0) return 'efficiency-poor';
    return 'bg-secondary';
}

function showToast(message, type = 'info') {
    Swal.fire({
        toast: true,
        position: 'top-end',
        icon: type,
        title: message,
        showConfirmButton: false,
        timer: 3000,
        timerProgressBar: true
    });
}

// ===== FUNCIONES PARA EL MODAL DE COSTES =====
function loadSavedCostSettings() {
    var savedSettings = localStorage.getItem('costSettings');
    if (savedSettings) {
        var settings = JSON.parse(savedSettings);
        $('#electricityPrice').val(settings.electricityPrice || 0.15);
        $('#gasolinePrice').val(settings.gasolinePrice || 1.60);
        $('#dieselPrice').val(settings.dieselPrice || 1.50);
        $('#gasolineConsumption').val(settings.gasolineConsumption || 6.5);
        $('#dieselConsumption').val(settings.dieselConsumption || 5.5);
        $('#gasolineEmissions').val(settings.gasolineEmissions || 120);
    }
}

// Función para mostrar alertas
function showAlert(message, type) {
    var alertHtml = `
        <div class="alert alert-${type} alert-dismissible fade show" role="alert">
            <i class="fas fa-${type === 'success' ? 'check-circle' : 'info-circle'} me-2"></i>
            ${message}
            <button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>
        </div>
    `;
    
    // Insertar al principio del contenedor principal
    $('.container').prepend(alertHtml);
    
    // Auto-eliminar después de 5 segundos
    setTimeout(function() {
        $('.alert').alert('close');
    }, 5000);
}

// Inicializar cuando el DOM esté listo
$(document).ready(function() {
    console.log('Document ready');
    
    // Verificar que la tabla existe
    if ($('#tripsTable').length) {
        console.log('Tabla encontrada');
    } else {
        console.error('NO se encuentra #tripsTable');
    }
    
    // Cargar configuración cuando se abre el modal de costes
    $('#costModal').on('show.bs.modal', function() {
        loadSavedCostSettings();
    });
    
    // Guardar configuración de costes
    $('#saveCostSettings').on('click', function() {
        // Obtener valores del modal
        var electricityPrice = parseFloat($('#electricityPrice').val());
        var gasolinePrice = parseFloat($('#gasolinePrice').val());
        var dieselPrice = parseFloat($('#dieselPrice').val());
        var gasolineConsumption = parseFloat($('#gasolineConsumption').val());
        var dieselConsumption = parseFloat($('#dieselConsumption').val());
        var gasolineEmissions = parseFloat($('#gasolineEmissions').val());
        
        // Guardar en localStorage
        localStorage.setItem('costSettings', JSON.stringify({
            electricityPrice: electricityPrice,
            gasolinePrice: gasolinePrice,
            dieselPrice: dieselPrice,
            gasolineConsumption: gasolineConsumption,
            dieselConsumption: dieselConsumption,
            gasolineEmissions: gasolineEmissions,
            lastUpdated: new Date().toISOString()
        }));
        
        // Cerrar modal
        $('#costModal').modal('hide');
        
        // Mostrar mensaje de éxito
        showAlert('¡Configuración guardada! Los costes se han actualizado.', 'success');
        
        // Opcional: Recalcular costes si ya hay datos cargados
        if (window.updateCostCalculations) {
            window.updateCostCalculations();
        }
    });
});

// ===== COMPARATIVA DE COSTES Y EMISIONES =====


async function loadEnergyComparison() {
    try {
        const response = await fetch('/api/energy_costs');
        currentEnergyData = await response.json();
        customCalculation = currentEnergyData.custom_calculation || false;
        updateEnergyComparisonUI();
    } catch (error) {
        console.error('Error cargando comparativa:', error);
    }
}

function updateEnergyComparisonUI() {
    if (!currentEnergyData) return;
    
    const d = currentEnergyData;
    
    // Costes
    document.getElementById('costElectric').textContent = d.costs.electric.toFixed(2) + ' €';
    document.getElementById('costElectricDetails').textContent = 
        d.totals.consumption_kwh.toFixed(1) + ' kWh × ' + d.prices.electricity.toFixed(2) + ' €/kWh';
    
    document.getElementById('costGasoline').textContent = d.costs.gasoline.toFixed(2) + ' €';
    document.getElementById('costGasolineDetails').textContent = 
        d.totals.distance_km.toFixed(1) + ' km × ' + d.consumptions.gasoline_l_100km + ' L/100km';
    
    document.getElementById('costDiesel').textContent = d.costs.diesel.toFixed(2) + ' €';
    document.getElementById('costDieselDetails').textContent = 
        d.totals.distance_km.toFixed(1) + ' km × ' + d.consumptions.diesel_l_100km + ' L/100km';
    
    // Ahorros
    document.getElementById('savingsGasolineAmount').textContent = d.savings.vs_gasoline.amount.toFixed(2) + ' €';
    document.getElementById('savingsGasolinePct').textContent = d.savings.vs_gasoline.percentage.toFixed(1) + '%';
    document.getElementById('savingsDieselAmount').textContent = d.savings.vs_diesel.amount.toFixed(2) + ' €';
    document.getElementById('savingsDieselPct').textContent = d.savings.vs_diesel.percentage.toFixed(1) + '%';
    
    // Emisiones
    document.getElementById('emissionsGasoline').textContent = d.emissions.gasoline_kg.toFixed(1) + ' kg';
    document.getElementById('emissionsDiesel').textContent = d.emissions.diesel_kg.toFixed(1) + ' kg';
    
    // Configuración actual
    document.getElementById('currentElectricityPrice').textContent = d.prices.electricity.toFixed(2);
    document.getElementById('currentGasolinePrice').textContent = d.prices.gasoline.toFixed(2);
    document.getElementById('currentDieselPrice').textContent = d.prices.diesel.toFixed(2);
    document.getElementById('currentGasolineConsumption').textContent = d.consumptions.gasoline_l_100km;
    document.getElementById('currentDieselConsumption').textContent = d.consumptions.diesel_l_100km;
    document.getElementById('currentCo2Gasoline').textContent = d.emissions_factors.gasoline_g_km;
    document.getElementById('currentCo2Diesel').textContent = d.emissions_factors.diesel_g_km;
    document.getElementById('totalDistance').textContent = d.totals.distance_km.toFixed(1);
    document.getElementById('totalConsumption').textContent = d.totals.consumption_kwh.toFixed(1);
    
    // Indicador de cálculo personalizado
    const configAlert = document.querySelector('.alert.alert-info');
    if (configAlert) {
        if (customCalculation) {
            configAlert.classList.remove('alert-info');
            configAlert.classList.add('alert-warning');
            configAlert.innerHTML = `
                <i class="bi bi-exclamation-triangle"></i>
                <strong>Cálculo personalizado activo</strong> - 
                Usando valores personalizados. 
                <button class="btn btn-sm btn-outline-secondary ms-2" onclick="resetToDefaults()">
                    Volver a valores por defecto
                </button>
            `;
        } else {
            configAlert.classList.remove('alert-warning');
            configAlert.classList.add('alert-info');
            configAlert.innerHTML = `
                <div class="row small">
                    <div class="col-md-3">
                        <strong>Precios actuales:</strong><br>
                        Electricidad: <span id="currentElectricityPrice">${d.prices.electricity.toFixed(2)}</span> €/kWh<br>
                        Gasolina: <span id="currentGasolinePrice">${d.prices.gasoline.toFixed(2)}</span> €/L<br>
                        Diésel: <span id="currentDieselPrice">${d.prices.diesel.toFixed(2)}</span> €/L
                    </div>
                    <div class="col-md-3">
                        <strong>Consumos referencia:</strong><br>
                        Gasolina: <span id="currentGasolineConsumption">${d.consumptions.gasoline_l_100km}</span> L/100km<br>
                        Diésel: <span id="currentDieselConsumption">${d.consumptions.diesel_l_100km}</span> L/100km
                    </div>
                    <div class="col-md-3">
                        <strong>Emisiones referencia:</strong><br>
                        Gasolina: <span id="currentCo2Gasoline">${d.emissions_factors.gasoline_g_km}</span> g/km<br>
                        Diésel: <span id="currentCo2Diesel">${d.emissions_factors.diesel_g_km}</span> g/km
                    </div>
                    <div class="col-md-3">
                        <strong>Totales:</strong><br>
                        Distancia: <span id="totalDistance">${d.totals.distance_km.toFixed(1)}</span> km<br>
                        Consumo: <span id="totalConsumption">${d.totals.consumption_kwh.toFixed(1)}</span> kWh
                    </div>
                </div>
            `;
        }
    }
    
    // Crear gráficos
    createSavingsChart();
    createEmissionsChart();
}

function createSavingsChart() {
    if (!currentEnergyData) return;
    
    const d = currentEnergyData;
    
    const trace1 = {
        x: ['BYD Eléctrico', 'Gasolina', 'Diésel'],
        y: [d.costs.electric, d.costs.gasoline, d.costs.diesel],
        type: 'bar',
        marker: {
            color: ['#FFC107', '#DC3545', '#0D6EFD']
        },
        text: [d.costs.electric.toFixed(2) + '€', d.costs.gasoline.toFixed(2) + '€', d.costs.diesel.toFixed(2) + '€'],
        textposition: 'auto',
        name: 'Coste Total'
    };
    
    const layout = {
        title: 'Comparativa de Costes',
        yaxis: { title: 'Coste (€)' },
        showlegend: false
    };
    
    Plotly.newPlot('savingsChart', [trace1], layout);
}

function createEmissionsChart() {
    if (!currentEnergyData) return;
    
    const d = currentEnergyData;
    
    const trace1 = {
        x: ['Gasolina', 'Diésel'],
        y: [d.emissions.gasoline_kg, d.emissions.diesel_kg],
        type: 'bar',
        marker: {
            color: ['#DC3545', '#0D6EFD']
        },
        text: [d.emissions.gasoline_kg.toFixed(1) + ' kg', d.emissions.diesel_kg.toFixed(1) + ' kg'],
        textposition: 'auto',
        name: 'Emisiones CO₂'
    };
    
    const layout = {
        title: 'Emisiones CO₂ Evitadas',
        yaxis: { title: 'CO₂ (kg)' },
        showlegend: false
    };
    
    Plotly.newPlot('emissionsChart', [trace1], layout);
}

async function calculateWithCustomValues() {
    try {
        // Obtener valores del formulario
        const useAllDates = document.getElementById('useAllDates').checked;
        const dateFrom = document.getElementById('dateFrom').value;
        const dateTo = document.getElementById('dateTo').value;
        
        const data = {
            electricity_price: parseFloat(document.getElementById('customElectricityPrice').value),
            gasoline_price: parseFloat(document.getElementById('customGasolinePrice').value),
            diesel_price: parseFloat(document.getElementById('customDieselPrice').value),
            gasoline_consumption: parseFloat(document.getElementById('customGasolineConsumption').value),
            diesel_consumption: parseFloat(document.getElementById('customDieselConsumption').value),
            co2_gasoline: parseFloat(document.getElementById('customCo2Gasoline').value),
            co2_diesel: parseFloat(document.getElementById('customCo2Diesel').value),
            date_from: useAllDates ? null : dateFrom,
            date_to: useAllDates ? null : dateTo
        };
        
        // Validar
        for (const [key, value] of Object.entries(data)) {
            if (key.startsWith('date_')) continue; // Ignorar fechas
            if (isNaN(value) || value < 0) {
                throw new Error(`Valor inválido para ${key}: ${value}`);
            }
        }
        
        // Validar fechas si se usan
        if (!useAllDates) {
            if (!dateFrom || !dateTo) {
                throw new Error('Debes especificar ambas fechas');
            }
            if (new Date(dateFrom) > new Date(dateTo)) {
                throw new Error('La fecha "Desde" no puede ser mayor que "Hasta"');
            }
        }
        
        // Mostrar loading
        showToast('Calculando con valores personalizados...', 'info');
        
        // Llamar a la API
        const response = await fetch('/api/energy_costs', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(data)
        });
        
        if (!response.ok) {
            throw new Error('Error en la API');
        }
        
        currentEnergyData = await response.json();
        customCalculation = true;
        
        // Actualizar UI
        updateEnergyComparisonUI();
        
        // Cerrar modal
        const modal = bootstrap.Modal.getInstance(document.getElementById('costCalculatorModal'));
        modal.hide();
        
        showToast('Cálculo personalizado aplicado', 'success');
        
    } catch (error) {
        console.error('Error en cálculo personalizado:', error);
        showToast('Error: ' + error.message, 'error');
    }
}

async function resetToDefaults() {
    try {
        customCalculation = false;
        await loadEnergyComparison();
        showToast('Valores por defecto restablecidos', 'success');
    } catch (error) {
        console.error('Error restableciendo valores:', error);
        showToast('Error restableciendo valores', 'error');
    }
}

function initializeEnergyComparison() {
    // Cargar datos iniciales
    loadEnergyComparison();
    
    // Establecer fechas por defecto (últimos 30 días)
    const today = new Date();
    const lastMonth = new Date();
    lastMonth.setDate(today.getDate() - 30);
    
    document.getElementById('dateFrom').value = lastMonth.toISOString().split('T')[0];
    document.getElementById('dateTo').value = today.toISOString().split('T')[0];
    
    // Actualizar cada 60 segundos
    setInterval(loadEnergyComparison, 60000);
}


// Función para etiquetar o editar el nombre de una ruta
function editRoute(tripId, currentName) {
    const newName = prompt("Nombre para este trayecto (ej: Casa-Trabajo, Colegio, etc.):", currentName);
    
    // Si el usuario cancela o no escribe nada nuevo, no hacemos nada
    if (newName === null || newName.trim() === currentName) return;

    fetch(`/api/trips/${tripId}/route`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ route_name: newName.trim() })
    })
    .then(response => response.json())
	.then(data => {
        if (data.success) {
            // 1. Forzamos la recarga de los datos desde el servidor
            loadTripsTable(); 
            
            // 2. Opcional: Si usas el sistema de avisos (Toasts)
            if (typeof showToast === 'function') {
                showToast('Ruta actualizada correctamente');
            }
        } else {
            alert("Error al guardar: " + data.error);
        }
    })
    .catch(error => {
        console.error('Error:', error);
        showToast('Error de conexión', 'error');
    });
}


// Cargar reglas desde la base de datos
async function loadRules() {
    try {
        const response = await fetch('/api/rules');
        const rules = await response.json();
        const tbody = document.getElementById('rulesBody');
        tbody.innerHTML = '';

        rules.forEach(rule => {
            tbody.innerHTML += `
                <tr>
                    <td><strong>${rule.name}</strong></td>
                    <td>${rule.min_dist} - ${rule.max_dist} km</td>
                    <td>${rule.start_hour} a ${rule.end_hour}</td>
                    <td>
                        <button class="btn btn-sm btn-outline-danger" onclick="deleteRule(${rule.id})">
                            <i class="bi bi-trash"></i>
                        </button>
                    </td>
                </tr>
            `;
        });
    } catch (error) {
        console.error('Error cargando reglas:', error);
    }
}

// Guardar nueva regla
document.getElementById('ruleForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const rule = {
        name: document.getElementById('ruleName').value,
        min_dist: parseFloat(document.getElementById('minDist').value),
        max_dist: parseFloat(document.getElementById('maxDist').value),
        start_hour: document.getElementById('startHour').value,
        end_hour: document.getElementById('endHour').value
    };

    const response = await fetch('/api/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(rule)
    });

    if (response.ok) {
        document.getElementById('ruleForm').reset();
        loadRules();
        showToast('Regla guardada correctamente');
    }
});

// Borrar regla
async function deleteRule(id) {
    if (!confirm('¿Seguro que quieres eliminar esta regla?')) return;
    const response = await fetch(`/api/rules/${id}`, { method: 'DELETE' });
    if (response.ok) loadRules();
}


// Función para aplicar las reglas de automatización a los viajes
async function applyRules() {
    try {
        // Mostramos un mensaje de "Procesando" para que el usuario sepa que está trabajando
        Swal.fire({
            title: 'Procesando rutas...',
            text: 'Estamos analizando tus viajes según tus reglas.',
            allowOutsideClick: false,
            didOpen: () => {
                Swal.showLoading();
            }
        });

        // Llamada al servidor (crearemos este endpoint en el siguiente paso)
        const response = await fetch('/api/rules/apply', { 
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        
        const result = await response.json();

        if (result.success) {
            // Si todo ha ido bien, refrescamos la tabla de viajes para ver los nombres nuevos
            await loadTripsTable(); 
            
            Swal.fire({
                title: '¡Completado!',
                text: `Se han identificado y etiquetado ${result.updated} viajes nuevos.`,
                icon: 'success'
            });
        } else {
            throw new Error(result.error || 'Error desconocido');
        }

    } catch (error) {
        console.error('Error al aplicar reglas:', error);
        Swal.fire({
            title: 'Atención',
            text: 'El motor de reglas está listo en la interfaz, pero aún necesitamos programar la lógica en el servidor.',
            icon: 'info'
        });
    }
}

// ============================================
// FIN DEL ARCHIVO
// ============================================

