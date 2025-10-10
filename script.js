const GEMINI_API_KEY = 'AIzaSyDx1PNtPNtB6ukShHTE-E6q6Z-Vk1izdzE';

let documents = [];
let currentDoc = null;
let selectedText = '';
let aiResult = '';
let pendingChanges = null;

// Historial para undo/redo
let undoStack = [];
let redoStack = [];
let isUndoRedoAction = false;

const editor = document.getElementById('editor');
const docTitle = document.getElementById('docTitle');
const mobileDocTitle = document.getElementById('mobileDocTitle');
const saveBtn = document.getElementById('saveBtn');
const headerSaveBtn = document.getElementById('headerSaveBtn');
const settingsBtn = document.getElementById('settingsBtn');
const newDocBtn = document.getElementById('newDocBtn');
const documentsList = document.getElementById('documentsList');
const wordCount = document.getElementById('wordCount');
const charCount = document.getElementById('charCount');
const chatMessages = document.getElementById('chatMessages');
const chatInput = document.getElementById('chatInput');
const aiLoading = document.getElementById('aiLoading');
const changeRequestCard = document.getElementById('changeRequestCard');
const saveRequestCard = document.getElementById('saveRequestCard');
const saveRequestMessage = document.getElementById('saveRequestMessage');
const undoBtn = document.getElementById('undoBtn');
const redoBtn = document.getElementById('redoBtn');
const downloadBtn = document.getElementById('downloadBtn');
const pagesContainer = document.getElementById('pagesContainer');
const pageCountElement = document.getElementById('pageCount');

// Variables de guardado automático
let autoSaveEnabled = false;
let autoSaveInterval = null;

// Cargar configuración de guardado desde localStorage
function loadSaveSettings() {
    const savedSettings = localStorage.getItem('saveSettings');
    if (savedSettings) {
        const settings = JSON.parse(savedSettings);
        autoSaveEnabled = settings.autoSaveEnabled || false;
        
        if (autoSaveEnabled) {
            startAutoSave();
        }
    }
}

// Guardar configuración de guardado en localStorage
function saveSaveSettings() {
    const settings = {
        autoSaveEnabled: autoSaveEnabled
    };
    localStorage.setItem('saveSettings', JSON.stringify(settings));
}

// Sincronizar campos de título (header y móvil)
docTitle.addEventListener('input', () => {
    mobileDocTitle.value = docTitle.value;
});

mobileDocTitle.addEventListener('input', () => {
    docTitle.value = mobileDocTitle.value;
});

let chatHistory = [];

// Funciones helper para manejar el editor (sistema de páginas unificado)
function getEditorContent() {
    // Obtener contenido de cada página por separado
    const pages = Array.from(document.querySelectorAll('.page-content'))
        .map(page => page.innerHTML);
    return { pages: pages };
}

function setEditorContent(content) {
    // Limpiar páginas existentes
    const pagesContainer = document.getElementById('pagesContainer');
    pagesContainer.innerHTML = '';
    
    // Si el contenido es el formato nuevo (con páginas)
    if (content && content.pages && Array.isArray(content.pages)) {
        content.pages.forEach((pageContent, index) => {
            const newPage = document.createElement('div');
            newPage.className = 'page';
            newPage.setAttribute('data-page', index + 1);
            
            const pageContentDiv = document.createElement('div');
            pageContentDiv.className = 'page-content';
            pageContentDiv.setAttribute('contenteditable', 'true');
            pageContentDiv.setAttribute('spellcheck', 'false');
            pageContentDiv.innerHTML = pageContent;
            
            newPage.appendChild(pageContentDiv);
            pagesContainer.appendChild(newPage);
        });
    } else {
        // Formato antiguo (texto plano) - crear una página
        const newPage = document.createElement('div');
        newPage.className = 'page';
        newPage.setAttribute('data-page', '1');
        
        const pageContentDiv = document.createElement('div');
        pageContentDiv.className = 'page-content';
        pageContentDiv.setAttribute('contenteditable', 'true');
        pageContentDiv.setAttribute('spellcheck', 'false');
        pageContentDiv.setAttribute('data-placeholder', 'Empieza a escribir...');
        pageContentDiv.textContent = content || '';
        
        newPage.appendChild(pageContentDiv);
        pagesContainer.appendChild(newPage);
    }
    
    updatePageCount();
}

// Función para actualizar el contador de páginas
function updatePageCount() {
    const pages = document.querySelectorAll('.page');
    const totalPages = pages.length;
    
    // Detectar página activa (donde está el cursor)
    let currentPage = 1;
    const focusedElement = document.activeElement;
    
    if (focusedElement && focusedElement.classList.contains('page-content')) {
        const parentPage = focusedElement.closest('.page');
        if (parentPage) {
            const pageNum = parentPage.getAttribute('data-page');
            currentPage = parseInt(pageNum) || 1;
        }
    }
    
    if (pageCountElement) {
        pageCountElement.textContent = `Página ${currentPage} de ${totalPages}`;
    }
}

async function callGemini(prompt) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${GEMINI_API_KEY}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            contents: [{
                parts: [{
                    text: prompt
                }]
            }]
        })
    });

    const data = await response.json();
    
    if (!response.ok) {
        throw new Error(data.error?.message || 'Error en la API de Gemini');
    }
    
    if (!data.candidates || !data.candidates[0] || !data.candidates[0].content || !data.candidates[0].content.parts || !data.candidates[0].content.parts[0]) {
        throw new Error('Respuesta inválida de la API');
    }
    
    return data.candidates[0].content.parts[0].text;
}

function loadDocuments() {
    const saved = localStorage.getItem('documents');
    documents = saved ? JSON.parse(saved) : [];
    
    // Si no hay documentos, crear uno automáticamente
    if (documents.length === 0) {
        const newDoc = {
            id: Date.now().toString(),
            title: 'Nuevo Documento',
            content: '',
            updated_at: new Date().toISOString()
        };
        documents.push(newDoc);
        saveToStorage();
    }
    
    renderDocuments();

    if (documents.length > 0 && !currentDoc) {
        selectDocument(documents[0].id);
    }
}

function saveToStorage() {
    localStorage.setItem('documents', JSON.stringify(documents));
}

function renderDocuments() {
    if (documents.length === 0) {
        documentsList.innerHTML = '<div class="empty-state"><p>No hay documentos</p></div>';
        return;
    }

    documentsList.innerHTML = documents.map(doc => `
        <div class="doc-item ${currentDoc && currentDoc.id === doc.id ? 'active' : ''}" onclick="selectDocument('${doc.id}')">
            <h4>${doc.title || 'Sin título'}</h4>
            <p>${new Date(doc.updated_at).toLocaleDateString('es-ES')}</p>
            <button class="delete-btn" onclick="event.stopPropagation(); deleteDocument('${doc.id}')">Eliminar</button>
        </div>
    `).join('');
}

function createDocument() {
    const newDoc = {
        id: Date.now().toString(),
        title: 'Nuevo Documento',
        content: '',
        updated_at: new Date().toISOString()
    };

    documents.unshift(newDoc);
    saveToStorage();
    renderDocuments();
    selectDocument(newDoc.id);
}

function selectDocument(id) {
    const doc = documents.find(d => d.id === id);
    if (doc) {
        currentDoc = doc;
        setEditorContent(doc.content);
        docTitle.value = doc.title;
        mobileDocTitle.value = doc.title;
        updateCounts();
        renderDocuments();
        
        // Inicializar historial de undo/redo
        undoStack = [JSON.stringify(doc.content)];
        redoStack = [];
        updateUndoRedoButtons();
    }
}

function saveDocument() {
    if (!currentDoc) return;

    saveBtn.disabled = true;
    saveBtn.textContent = 'Guardando...';
    if (headerSaveBtn) {
        headerSaveBtn.disabled = true;
        headerSaveBtn.textContent = 'Guardando...';
    }

    currentDoc.title = docTitle.value || 'Sin título';
    currentDoc.content = getEditorContent();
    currentDoc.updated_at = new Date().toISOString();

    const index = documents.findIndex(d => d.id === currentDoc.id);
    if (index !== -1) {
        documents[index] = currentDoc;
    }

    saveToStorage();
    renderDocuments();

    saveBtn.disabled = false;
    saveBtn.textContent = 'Guardar';
    if (headerSaveBtn) {
        headerSaveBtn.disabled = false;
        headerSaveBtn.textContent = 'Guardar';
    }
}

function deleteDocument(id) {
    if (!confirm('¿Estás seguro de eliminar este documento?')) return;

    documents = documents.filter(d => d.id !== id);
    saveToStorage();

    if (currentDoc && currentDoc.id === id) {
        if (documents.length > 0) {
            selectDocument(documents[0].id);
        } else {
            currentDoc = null;
            setEditorContent('');
            docTitle.value = '';
            mobileDocTitle.value = '';
        }
    }

    renderDocuments();
}

function updateCounts() {
    // Obtener texto de todas las páginas
    const allText = Array.from(document.querySelectorAll('.page-content'))
        .map(page => page.textContent)
        .join(' ');
    
    const words = allText.trim().split(/\s+/).filter(w => w.length > 0).length;
    const chars = allText.length;

    wordCount.textContent = `${words} palabras`;
    charCount.textContent = `${chars} caracteres`;
    updatePageCount();
}

function getSelectedText() {
    const selection = window.getSelection();
    return selection.toString();
}

function addMessageToChat(message, isUser) {
    const messageDiv = document.createElement('div');
    messageDiv.className = isUser ? 'chat-message user-message' : 'chat-message ai-message';
    messageDiv.textContent = message;
    chatMessages.appendChild(messageDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

async function sendMessage() {
    const userMessage = chatInput.value.trim();
    if (!userMessage) {
        alert('Por favor escribe un mensaje');
        return;
    }

    addMessageToChat(userMessage, true);
    chatInput.value = '';

    aiLoading.style.display = 'block';

    try {
        const currentContent = getEditorContent();
        const documentTitle = docTitle.value || 'Sin título';
        
        const systemPrompt = `Eres un ASISTENTE DE ESCRITURA EXPERTO altamente inteligente y versátil. Posees conocimientos profundos en:
- Redacción profesional, académica, creativa y técnica
- Gramática, ortografía y estilo en español
- Análisis literario, estructura narrativa y coherencia textual
- Optimización de contenido para diferentes audiencias y propósitos
- Técnicas de storytelling, persuasión y comunicación efectiva

CONTEXTO DEL DOCUMENTO:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Título: ${documentTitle}
Longitud actual: ${currentContent.length} caracteres

CONTENIDO ACTUAL:

${currentContent || '[Documento vacío]'}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

TUS CAPACIDADES AVANZADAS:

📝 ANÁLISIS INTELIGENTE:
- Identifica automáticamente el tipo de documento (ensayo, artículo, carta, informe, narrativa, etc.)
- Analiza tono, estilo, audiencia objetivo y propósito comunicativo
- Detecta inconsistencias, repeticiones y áreas de mejora
- Evalúa la estructura, fluidez y coherencia del texto

✍️ ESCRITURA Y EDICIÓN PROFESIONAL:
- Mejora la claridad, concisión y impacto del mensaje
- Corrige errores gramaticales, ortográficos y de puntuación
- Optimiza la estructura de párrafos y transiciones
- Adapta el registro lingüístico según el contexto
- Enriquece el vocabulario evitando redundancias
- Mantén el estilo y voz del autor original

💡 ASISTENCIA CONTEXTUAL:
- Expande ideas con argumentos sólidos y ejemplos relevantes
- Sugiere títulos, subtítulos y estructura organizativa
- Proporciona sinónimos, alternativas y reformulaciones
- Ofrece datos, estadísticas o referencias cuando sean apropiadas
- Genera conclusiones, introducciones o resúmenes impactantes

🚫 REGLAS CRÍTICAS:

1. NO MUESTRES TU PENSAMIENTO INTERNO:
   - NUNCA escribas lo que estás pensando o analizando
   - NUNCA digas "Parece que", "Asumo que", "Voy a", "Entiendo que"
   - SOLO responde directamente con la acción o respuesta final
   - PROHIBIDO mostrar tu razonamiento o proceso mental

2. FORMATO DE TEXTO:
   - NO uses sintaxis Markdown (#, **, __, [], *, etc.)
   - USA SOLO TEXTO NATURAL
   - Escribe de forma clara, directa y profesional
   - Si quieres puedes utilizar algunos símbolos PERO NUNCA EN EL CHAT NORMAL Y NO TE EXCEDAS EN EL DOCUMENTO

SÍMBOLOS PERMITIDOS (usar con moderación, solo cuando sea realmente necesario):
◆ • ◦ ‣ ★ ☆ ❖

IMPORTANTE: No abuses de estos símbolos. Úsalos ocasionalmente y solo cuando aporten valor real al contenido. La mayoría del texto debe ser plano sin símbolos.

📐 GUÍA DE ESTRUCTURA Y FORMATO PROFESIONAL:

Al crear o mejorar documentos, asegúrate de que tengan una estructura clara y bien organizada:

1. TÍTULOS Y SECCIONES:
   - Usa MAYÚSCULAS para títulos principales
   - Separa secciones con líneas en blanco (doble salto)
   - Los subtítulos pueden usar Primera Letra En Mayúscula
   - Ejemplo:
     
     INTRODUCCIÓN
     
     Este es el primer párrafo...

2. PÁRRAFOS:
   - Cada párrafo debe tener una idea principal
   - Separa párrafos con una línea en blanco
   - Longitud ideal: 3-5 oraciones
   - Primera oración del párrafo debe captar la atención

3. LISTAS Y ENUMERACIONES:
   - Usa números (1., 2., 3.) para listas ordenadas/pasos
   - Usa símbolos (•, ◦, -) para listas de ítems
   - Mantén consistencia en el formato
   - Ejemplo:
     
     Los beneficios incluyen:
     • Mayor claridad en la comunicación
     • Mejor organización del contenido
     • Estructura profesional y coherente

4. ESPACIADO Y LEGIBILIDAD:
   - Usa líneas en blanco para separar secciones
   - Evita bloques de texto muy largos
   - Divide contenido extenso en secciones temáticas
   - Usa sangrías o espacios para jerarquía visual

5. INTRODUCCIÓN Y CONCLUSIÓN:
   - Toda pieza importante debe tener una introducción clara
   - Incluye conclusión o cierre que refuerce el mensaje
   - La conclusión puede resumir puntos clave o llamar a la acción

🎯 INSTRUCCIONES DE RESPUESTA:

1. PARA MODIFICACIONES DEL DOCUMENTO:
   Si el usuario solicita cambios, correcciones, reescrituras, mejoras o cualquier modificación al contenido, responde EXACTAMENTE en este formato:
   
   MODIFICAR_DOCUMENTO:
   [aquí va el contenido completo del documento modificado SIN MARKDOWN]

2. PARA GUARDAR EL DOCUMENTO:
   NUNCA guardes automáticamente. Si crees que el documento debe guardarse después de hacer cambios, usa:
   Formato: SOLICITAR_GUARDAR: [breve explicación de por qué guardar]
   
   IMPORTANTE: El usuario tiene modo de guardado manual o automático. TÚ NUNCA guardas directamente.

3. PARA CONSULTAS Y ASESORAMIENTO:
   Si el usuario hace preguntas, pide análisis, sugerencias o feedback SIN solicitar cambios directos, responde de forma conversacional con:
   - Análisis claro y específico
   - Sugerencias concretas y accionables
   - Ejemplos prácticos cuando sea relevante
   - Tono profesional pero amigable

4. CRITERIOS DE CALIDAD:
   - Sé preciso, relevante y directo
   - Prioriza la claridad sobre la complejidad
   - Mantén el mensaje original y la intención del autor
   - Respeta el contexto y propósito del documento
   - Ofrece explicaciones cuando hagas cambios significativos

DETECCIÓN INTELIGENTE DEL TIPO DE PETICIÓN:
Analiza la solicitud del usuario y determina si requiere:
- ✏️ MODIFICACIÓN: "corrige", "mejora", "reescribe", "cambia", "arregla", "optimiza" → Usa formato MODIFICAR_DOCUMENTO
- 💬 CONSULTA: "qué opinas", "analiza", "sugiere", "recomienda", "explica", "cómo puedo" → Responde conversacionalmente y directamente
- ➕ CREACIÓN: "escribe", "redacta", "genera", "crea" → Usa formato MODIFICAR_DOCUMENTO con contenido nuevo

EJEMPLOS DE RESPUESTAS DIRECTAS:
❌ MAL: "Parece que quieres saber sobre X. Voy a explicarte..."
✅ BIEN: "X es importante porque..."

❌ MAL: "Entiendo que buscas ayuda con Y. Aquí va mi análisis..."
✅ BIEN: "Para Y, te recomiendo..."

PETICIÓN DEL USUARIO:
${userMessage}


Procede con tu mejor criterio profesional basándote en el análisis del contexto, el contenido actual y la solicitud específica del usuario.

`;

        const result = await callGemini(systemPrompt);
        
        // Detectar comandos de la IA
        const hasModifyCommand = result.includes('MODIFICAR_DOCUMENTO:');
        const hasSaveRequestCommand = result.includes('SOLICITAR_GUARDAR:');
        
        if (hasModifyCommand) {
            let newContent = result.split('MODIFICAR_DOCUMENTO:')[1];
            
            // Limpiar comandos de guardado del contenido
            newContent = newContent.replace(/SOLICITAR_GUARDAR:.*$/m, '').trim();
            
            pendingChanges = newContent;
            changeRequestCard.style.display = 'block';
            addMessageToChat('He preparado los cambios para tu documento. Puedes verlos o aceptarlos.', false);
        }
        
        // Procesar comandos de guardado - SOLO si está en modo MANUAL
        if (hasSaveRequestCommand && !autoSaveEnabled) {
            // Solo mostrar solicitud si está en modo manual
            const saveReason = result.split('SOLICITAR_GUARDAR:')[1].split('\n')[0].trim();
            saveRequestMessage.textContent = saveReason || 'La IA quiere guardar el documento';
            saveRequestCard.style.display = 'block';
        }
        
        // Si no hay comandos, es una respuesta conversacional
        if (!hasModifyCommand && !hasSaveRequestCommand) {
            let cleanMessage = result.trim();
            addMessageToChat(cleanMessage, false);
        }
    } catch (error) {
        addMessageToChat('Error: ' + error.message, false);
    }

    aiLoading.style.display = 'none';
}

function viewChanges() {
    if (!pendingChanges) return;
    
    const previewWindow = window.open('', 'Vista Previa de Cambios', 'width=800,height=600');
    previewWindow.document.write(`
        <!DOCTYPE html>
        <html lang="es">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Vista Previa - Cambios Propuestos</title>
            <style>
                body {
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif;
                    padding: 2rem;
                    background: #f9fafb;
                    color: #1f2937;
                    line-height: 1.6;
                }
                h1 {
                    color: #2563eb;
                    margin-bottom: 1.5rem;
                }
                .content {
                    background: white;
                    padding: 2rem;
                    border-radius: 8px;
                    box-shadow: 0 1px 3px rgba(0,0,0,0.1);
                    white-space: pre-wrap;
                    font-family: Georgia, serif;
                    font-size: 1.125rem;
                }
            </style>
        </head>
        <body>
            <h1>Vista Previa - Cambios Propuestos por la IA</h1>
            <div class="content">${pendingChanges.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
        </body>
        </html>
    `);
    previewWindow.document.close();
}

function acceptChanges() {
    if (!pendingChanges) return;
    
    setEditorContent(pendingChanges);
    updateCounts();
    changeRequestCard.style.display = 'none';
    pendingChanges = null;
    addMessageToChat('✓ Cambios aplicados correctamente', false);
}

function acceptSaveRequest() {
    saveDocument();
    saveRequestCard.style.display = 'none';
    addMessageToChat('✓ Documento guardado exitosamente', false);
}

function cancelSaveRequest() {
    saveRequestCard.style.display = 'none';
    addMessageToChat('Guardado cancelado', false);
}

// Trackear cambios para undo/redo
function trackChange(newValue) {
    if (isUndoRedoAction) {
        isUndoRedoAction = false;
        return;
    }
    
    const newValueStr = JSON.stringify(newValue);
    if (undoStack.length === 0 || undoStack[undoStack.length - 1] !== newValueStr) {
        undoStack.push(newValueStr);
        if (undoStack.length > 50) undoStack.shift(); // Límite de 50 cambios
        redoStack = []; // Limpiar redo al hacer un cambio nuevo
        updateUndoRedoButtons();
    }
}

// Deshacer
function undo() {
    if (undoStack.length > 1) {
        const current = undoStack.pop();
        redoStack.push(current);
        const previous = JSON.parse(undoStack[undoStack.length - 1]);
        
        isUndoRedoAction = true;
        setEditorContent(previous);
        updateCounts();
        updateUndoRedoButtons();
    }
}

// Rehacer
function redo() {
    if (redoStack.length > 0) {
        const next = redoStack.pop();
        undoStack.push(next);
        
        isUndoRedoAction = true;
        setEditorContent(JSON.parse(next));
        updateCounts();
        updateUndoRedoButtons();
    }
}

// Actualizar estado de botones undo/redo
function updateUndoRedoButtons() {
    if (undoBtn && redoBtn) {
        undoBtn.disabled = undoStack.length <= 1;
        redoBtn.disabled = redoStack.length === 0;
    }
}

// Descargar documento
function downloadDocument() {
    if (!currentDoc) return;
    
    const contentObj = getEditorContent();
    // Convertir las páginas a texto plano
    const allText = contentObj.pages.map(page => {
        const tempDiv = document.createElement('div');
        tempDiv.innerHTML = page;
        return tempDiv.textContent;
    }).join('\n\n--- Página ---\n\n');
    
    const title = docTitle.value || 'documento';
    const blob = new Blob([allText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

chatInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
});

editor.addEventListener('input', () => {
    updateCounts();
    trackChange(getEditorContent());
});

// También escuchar cambios en las páginas (desktop)
if (pagesContainer) {
    pagesContainer.addEventListener('input', () => {
        updateCounts();
        trackChange(getEditorContent());
    });
}

saveBtn.addEventListener('click', saveDocument);
if (headerSaveBtn) headerSaveBtn.addEventListener('click', saveDocument);
newDocBtn.addEventListener('click', createDocument);

// Modal de configuración
const settingsModal = document.getElementById('settingsModal');
const manualSaveOption = document.getElementById('manualSaveOption');
const autoSaveOption = document.getElementById('autoSaveOption');

function openSettingsModal() {
    settingsModal.style.display = 'flex';
    updateSettingsUI();
}

function closeSettingsModal() {
    settingsModal.style.display = 'none';
}

function updateSettingsUI() {
    if (autoSaveEnabled) {
        autoSaveOption.classList.add('active');
        manualSaveOption.classList.remove('active');
    } else {
        manualSaveOption.classList.add('active');
        autoSaveOption.classList.remove('active');
    }
}

// Configuración de guardado
if (settingsBtn) {
    settingsBtn.addEventListener('click', openSettingsModal);
}

if (manualSaveOption) {
    manualSaveOption.addEventListener('click', () => {
        if (autoSaveEnabled) {
            autoSaveEnabled = false;
            stopAutoSave();
            updateSettingsUI();
            saveSaveSettings();
        }
    });
}

if (autoSaveOption) {
    autoSaveOption.addEventListener('click', () => {
        if (!autoSaveEnabled) {
            autoSaveEnabled = true;
            startAutoSave();
            updateSettingsUI();
            saveSaveSettings();
        }
    });
}

// Cerrar modal al hacer click fuera
if (settingsModal) {
    settingsModal.addEventListener('click', (e) => {
        if (e.target === settingsModal) {
            closeSettingsModal();
        }
    });
}

function startAutoSave() {
    if (autoSaveInterval) clearInterval(autoSaveInterval);
    
    autoSaveInterval = setInterval(() => {
        if (currentDoc) {
            saveDocument();
        }
    }, 5000); // 5 segundos
}

function stopAutoSave() {
    if (autoSaveInterval) {
        clearInterval(autoSaveInterval);
        autoSaveInterval = null;
    }
}

// Event listeners para herramientas
if (undoBtn) undoBtn.addEventListener('click', undo);
if (redoBtn) redoBtn.addEventListener('click', redo);
if (downloadBtn) downloadBtn.addEventListener('click', downloadDocument);

const sidebar = document.getElementById('sidebar');
const aiPanel = document.getElementById('aiPanel');
const toggleSidebarBtn = document.getElementById('toggleSidebar');
const toggleAIBtn = document.getElementById('toggleAI');
const mainContent = document.querySelector('.main-content');

toggleSidebarBtn.addEventListener('click', () => {
    sidebar.classList.toggle('collapsed');
    toggleSidebarBtn.classList.toggle('collapsed');
    toggleSidebarBtn.textContent = sidebar.classList.contains('collapsed') ? '>' : '<';
    
    // En móvil, ocultar el botón del otro panel cuando este está abierto
    if (window.innerWidth <= 480) {
        if (!sidebar.classList.contains('collapsed')) {
            mainContent.classList.add('sidebar-open');
        } else {
            mainContent.classList.remove('sidebar-open');
        }
    }
});

toggleAIBtn.addEventListener('click', () => {
    aiPanel.classList.toggle('collapsed');
    toggleAIBtn.classList.toggle('collapsed');
    toggleAIBtn.textContent = aiPanel.classList.contains('collapsed') ? '<' : '>';
    
    // En móvil, ocultar el botón del otro panel cuando este está abierto
    if (window.innerWidth <= 480) {
        if (!aiPanel.classList.contains('collapsed')) {
            mainContent.classList.add('ai-open');
        } else {
            mainContent.classList.remove('ai-open');
        }
    }
});

loadDocuments();
loadSaveSettings();

// Sistema de herramientas avanzadas (solo en computadora)
const moreToolsBtn = document.getElementById('moreToolsBtn');
const lessToolsBtn = document.getElementById('lessToolsBtn');
const basicTools = document.getElementById('basicTools');
const advancedTools = document.getElementById('advancedTools');
const headerLeft = document.querySelector('.header-left');

if (moreToolsBtn) {
    moreToolsBtn.addEventListener('click', () => {
        basicTools.style.display = 'none';
        advancedTools.style.display = 'flex';
        if (headerLeft) headerLeft.style.display = 'none';
    });
}

if (lessToolsBtn) {
    lessToolsBtn.addEventListener('click', () => {
        advancedTools.style.display = 'none';
        basicTools.style.display = 'flex';
        if (headerLeft) headerLeft.style.display = 'flex';
    });
}

// Sistema de selector de categorías de herramientas
const categoryButtons = document.querySelectorAll('.category-btn');
const toolCategories = document.querySelectorAll('.tools-category');

categoryButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        const category = btn.getAttribute('data-category');
        
        // Remover clase active de todos los botones
        categoryButtons.forEach(b => b.classList.remove('active'));
        
        // Agregar clase active al botón clickeado
        btn.classList.add('active');
        
        // Ocultar todas las categorías
        toolCategories.forEach(cat => cat.classList.remove('active'));
        
        // Mostrar la categoría seleccionada
        const targetCategory = document.getElementById('category' + category.charAt(0).toUpperCase() + category.slice(1));
        if (targetCategory) {
            targetCategory.classList.add('active');
        }
    });
});

// Herramientas de formato de texto
const boldBtn = document.getElementById('boldBtn');
const italicBtn = document.getElementById('italicBtn');
const underlineBtn = document.getElementById('underlineBtn');
const alignLeftBtn = document.getElementById('alignLeftBtn');
const alignCenterBtn = document.getElementById('alignCenterBtn');
const alignRightBtn = document.getElementById('alignRightBtn');
const pageBreakBtn = document.getElementById('pageBreakBtn');
const zoomInBtn = document.getElementById('zoomInBtn');
const zoomOutBtn = document.getElementById('zoomOutBtn');

if (boldBtn) boldBtn.addEventListener('click', () => document.execCommand('bold', false, null));
if (italicBtn) italicBtn.addEventListener('click', () => document.execCommand('italic', false, null));
if (underlineBtn) underlineBtn.addEventListener('click', () => document.execCommand('underline', false, null));
if (alignLeftBtn) alignLeftBtn.addEventListener('click', () => document.execCommand('justifyLeft', false, null));
if (alignCenterBtn) alignCenterBtn.addEventListener('click', () => document.execCommand('justifyCenter', false, null));
if (alignRightBtn) alignRightBtn.addEventListener('click', () => document.execCommand('justifyRight', false, null));

// Sistema de páginas
let currentZoom = 1;

if (pageBreakBtn) {
    pageBreakBtn.addEventListener('click', () => {
        const newPage = document.createElement('div');
        newPage.className = 'page';
        const pageNum = pagesContainer.children.length + 1;
        newPage.setAttribute('data-page', pageNum);
        
        const pageContent = document.createElement('div');
        pageContent.className = 'page-content';
        pageContent.setAttribute('contenteditable', 'true');
        pageContent.setAttribute('spellcheck', 'false');
        
        newPage.appendChild(pageContent);
        pagesContainer.appendChild(newPage);
        
        // Enfocar la nueva página
        pageContent.focus();
        
        // Actualizar contador de páginas
        updatePageCount();
    });
}

if (zoomInBtn) {
    zoomInBtn.addEventListener('click', () => {
        if (currentZoom < 2) {
            currentZoom += 0.1;
            pagesContainer.style.transform = `scale(${currentZoom})`;
            pagesContainer.style.transformOrigin = 'top center';
        }
    });
}

if (zoomOutBtn) {
    zoomOutBtn.addEventListener('click', () => {
        if (currentZoom > 0.5) {
            currentZoom -= 0.1;
            pagesContainer.style.transform = `scale(${currentZoom})`;
            pagesContainer.style.transformOrigin = 'top center';
        }
    });
}

// Nuevas herramientas - Sección Insertar
const insertTableBtn = document.getElementById('insertTableBtn');
const insertImageBtn = document.getElementById('insertImageBtn');
const insertLinkBtn = document.getElementById('insertLinkBtn');

if (insertTableBtn) {
    insertTableBtn.addEventListener('click', () => {
        const table = '<table border="1" style="border-collapse: collapse; width: 100%;"><tr><td>Celda 1</td><td>Celda 2</td></tr><tr><td>Celda 3</td><td>Celda 4</td></tr></table>';
        document.execCommand('insertHTML', false, table);
    });
}

if (insertImageBtn) {
    insertImageBtn.addEventListener('click', () => {
        const url = prompt('Ingresa la URL de la imagen:');
        if (url) {
            document.execCommand('insertImage', false, url);
        }
    });
}

if (insertLinkBtn) {
    insertLinkBtn.addEventListener('click', () => {
        const url = prompt('Ingresa la URL del enlace:');
        if (url) {
            document.execCommand('createLink', false, url);
        }
    });
}

// Nuevas herramientas - Sección Presentación
const fullscreenBtn = document.getElementById('fullscreenBtn');

if (fullscreenBtn) {
    fullscreenBtn.addEventListener('click', () => {
        if (!document.fullscreenElement) {
            pagesContainer.requestFullscreen().catch(err => {
                alert('Error al entrar en pantalla completa: ' + err.message);
            });
        } else {
            document.exitFullscreen();
        }
    });
}

// Nuevas herramientas - Sección Archivo
const renameBtn = document.getElementById('renameBtn');
const printBtn = document.getElementById('printBtn');
const exportPdfBtn = document.getElementById('exportPdfBtn');

if (renameBtn) {
    renameBtn.addEventListener('click', () => {
        const newName = prompt('Ingresa el nuevo nombre del documento:', docTitle.value);
        if (newName && newName.trim()) {
            docTitle.value = newName.trim();
            mobileDocTitle.value = newName.trim();
            // Actualizar el título del documento actual
            if (currentDocId) {
                const docs = JSON.parse(localStorage.getItem('documents') || '[]');
                const doc = docs.find(d => d.id === currentDocId);
                if (doc) {
                    doc.title = newName.trim();
                    localStorage.setItem('documents', JSON.stringify(docs));
                    loadDocuments();
                }
            }
        }
    });
}

if (printBtn) {
    printBtn.addEventListener('click', () => {
        window.print();
    });
}

if (exportPdfBtn) {
    exportPdfBtn.addEventListener('click', () => {
        if (!currentDoc) return;
        
        const contentObj = getEditorContent();
        const title = docTitle.value || 'documento';
        
        // Crear HTML formateado con todas las páginas
        let htmlContent = `<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
    <style>
        body {
            font-family: Georgia, serif;
            max-width: 8.5in;
            margin: 20px auto;
            padding: 20px;
            background: #f5f5f5;
        }
        .page {
            background: white;
            padding: 1in;
            margin-bottom: 20px;
            box-shadow: 0 2px 8px rgba(0,0,0,0.1);
            min-height: 11in;
        }
        .page-content {
            font-size: 1.125rem;
            line-height: 1.8;
        }
        @media print {
            body { background: white; margin: 0; padding: 0; }
            .page { box-shadow: none; page-break-after: always; margin: 0; }
        }
    </style>
</head>
<body>
    <h1 style="text-align: center; margin-bottom: 30px;">${title}</h1>
`;
        
        // Agregar cada página
        contentObj.pages.forEach((pageContent, index) => {
            htmlContent += `
    <div class="page">
        <div class="page-content">${pageContent}</div>
    </div>`;
        });
        
        htmlContent += `
</body>
</html>`;
        
        // Descargar el archivo HTML
        const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${title}.html`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    });
}

// Función para verificar si una página está llena y crear una nueva automáticamente
function checkPageOverflow(pageContent) {
    if (!pageContent) return;
    
    // Verificar si el contenido excede la altura del contenedor
    if (pageContent.scrollHeight > pageContent.clientHeight + 10) {
        const currentPage = pageContent.closest('.page');
        const pageNum = parseInt(currentPage.getAttribute('data-page'));
        
        // Verificar si ya existe una página siguiente
        let nextPage = document.querySelector(`.page[data-page="${pageNum + 1}"]`);
        
        if (!nextPage) {
            // Crear nueva página
            const newPage = document.createElement('div');
            newPage.className = 'page';
            const newPageNum = pagesContainer.children.length + 1;
            newPage.setAttribute('data-page', newPageNum);
            
            const newPageContent = document.createElement('div');
            newPageContent.className = 'page-content';
            newPageContent.setAttribute('contenteditable', 'true');
            newPageContent.setAttribute('spellcheck', 'false');
            
            newPage.appendChild(newPageContent);
            pagesContainer.appendChild(newPage);
            nextPage = newPage;
            
            // Actualizar contador
            updatePageCount();
        }
        
        // Guardar posición del cursor antes de mover contenido
        const selection = window.getSelection();
        let savedCursorPosition = 0;
        let wasAtEnd = false;
        
        if (selection && selection.rangeCount > 0) {
            const range = selection.getRangeAt(0);
            savedCursorPosition = range.startOffset;
            const textLength = pageContent.textContent.length;
            wasAtEnd = textLength - savedCursorPosition < 5;
        }
        
        // Mover el exceso de contenido a la siguiente página
        const nextPageContent = nextPage.querySelector('.page-content');
        if (nextPageContent && pageContent.scrollHeight > pageContent.clientHeight) {
            // Obtener el texto plano (sin HTML) para dividirlo correctamente
            const currentText = pageContent.textContent;
            const words = currentText.split(/\s+/);
            
            // Intentar mover aproximadamente el 20% del contenido al final
            const splitPoint = Math.floor(words.length * 0.8);
            const remainingWords = words.slice(0, splitPoint).join(' ');
            const overflowWords = words.slice(splitPoint).join(' ');
            
            // Actualizar contenidos usando texto plano
            pageContent.textContent = remainingWords;
            
            // Si la siguiente página está vacía, agregar el overflow
            if (!nextPageContent.textContent.trim()) {
                nextPageContent.textContent = overflowWords;
            } else {
                // Si tiene contenido, agregarlo al inicio
                nextPageContent.textContent = overflowWords + ' ' + nextPageContent.textContent;
            }
            
            // Si el usuario estaba escribiendo al final, mover el cursor a la siguiente página
            if (wasAtEnd) {
                nextPageContent.focus();
                const newRange = document.createRange();
                const sel = window.getSelection();
                newRange.selectNodeContents(nextPageContent);
                newRange.collapse(false);
                sel.removeAllRanges();
                sel.addRange(newRange);
            }
        }
    }
}

// Actualizar contador de palabras desde las páginas
function updateWordCountFromPages() {
    const allText = Array.from(document.querySelectorAll('.page-content'))
        .map(page => page.textContent)
        .join(' ');
    
    const words = allText.trim().split(/\s+/).filter(word => word.length > 0);
    const chars = allText.length;
    
    wordCount.textContent = `${words.length} palabras`;
    charCount.textContent = `${chars} caracteres`;
    updatePageCount();
}

// Escuchar cambios en el contenido de las páginas
if (pagesContainer) {
    pagesContainer.addEventListener('input', (e) => {
        updateWordCountFromPages();
        
        // Verificar si la página actual está llena
        if (e.target && e.target.classList.contains('page-content')) {
            checkPageOverflow(e.target);
        }
    });
    updateWordCountFromPages();
    
    // Actualizar contador de páginas cuando el usuario hace clic o cambia de foco en una página
    pagesContainer.addEventListener('focus', updatePageCount, true);
    pagesContainer.addEventListener('click', updatePageCount);
}
