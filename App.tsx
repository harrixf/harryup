import React, { useState, useEffect } from 'react';
import { UploadIcon, MagicIcon, CheckIcon, UndoIcon, RedoIcon, DownloadIcon, PlusIcon, MenuIcon, XMarkIcon, ClockIcon, AlertIcon, TrashIcon } from './components/Icons';
import { AudioPlayer } from './components/AudioPlayer';
import { Editor } from './components/Editor';
import { transcribeAudio, refineTranscript } from './services/geminiService';
import { TranscriptSegment, EditMode, ProcessingState, Language, StoredSession } from './types';

interface HistoryState {
  segments: TranscriptSegment[];
  mode: EditMode;
}

const App: React.FC = () => {
  // Core State
  const [file, setFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState<string>(""); // Keep track of name even if File is missing (reload)
  const [sessionId, setSessionId] = useState<string | null>(null);
  
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [processingState, setProcessingState] = useState<ProcessingState>({ status: 'idle' });
  const [currentTime, setCurrentTime] = useState(0);
  const [seekRequest, setSeekRequest] = useState<number | null>(null);
  const [editMode, setEditMode] = useState<EditMode>(EditMode.RAW);
  const [language, setLanguage] = useState<Language>('es');
  
  // UI State
  const [showDownloadMenu, setShowDownloadMenu] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [savedSessions, setSavedSessions] = useState<StoredSession[]>([]);
  
  // History State
  const [history, setHistory] = useState<HistoryState[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);

  // --- PERSISTENCE LOGIC ---

  // Load sessions from localStorage on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem('chronicle_sessions');
      if (stored) {
        const sessions: StoredSession[] = JSON.parse(stored);
        // Sort by date descending
        setSavedSessions(sessions.sort((a, b) => b.date - a.date));
      }
    } catch (e) {
      console.error("Failed to load sessions from storage", e);
    }
  }, []);

  // Autosave current session
  useEffect(() => {
    if (!sessionId || segments.length === 0) return;

    const sessionToSave: StoredSession = {
      id: sessionId,
      name: fileName || `Transcripción ${new Date().toLocaleDateString()}`,
      date: Date.now(),
      segments: segments,
      language: language,
      editMode: editMode
    };

    // Update state and localStorage
    const updatedSessions = [sessionToSave, ...savedSessions.filter(s => s.id !== sessionId)];
    setSavedSessions(updatedSessions);
    localStorage.setItem('chronicle_sessions', JSON.stringify(updatedSessions));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments, editMode, fileName]); // Autosave on these changes

  const loadSession = (session: StoredSession) => {
    if (window.confirm(language === 'es' ? '¿Cargar transcripción guardada? Se perderán los cambios no guardados actuales.' : 'Kargatu gordetako transkripzioa? Gorde gabeko aldaketak galduko dira.')) {
      setSessionId(session.id);
      setFileName(session.name);
      setSegments(session.segments);
      setLanguage(session.language);
      setEditMode(session.editMode);
      
      // Reset ephemeral state
      setFile(null); // Audio is not persisted
      setHistory([{ segments: session.segments, mode: session.editMode }]);
      setHistoryIndex(0);
      setProcessingState({ status: 'completed' }); // Go straight to editor
      setIsSidebarOpen(false);
    }
  };

  const deleteSession = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (window.confirm(language === 'es' ? '¿Eliminar esta transcripción?' : 'Ezabatu transkripzio hau?')) {
      const updated = savedSessions.filter(s => s.id !== id);
      setSavedSessions(updated);
      localStorage.setItem('chronicle_sessions', JSON.stringify(updated));
      
      if (sessionId === id) {
        resetApp();
      }
    }
  };

  // --- END PERSISTENCE LOGIC ---

  const resetApp = () => {
    setFile(null);
    setFileName("");
    setSessionId(null);
    setProcessingState({ status: 'idle' }); 
    setSegments([]); 
    setHistory([]);
    setHistoryIndex(-1);
  };

  const addToHistory = (newSegments: TranscriptSegment[], mode: EditMode) => {
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push({
      segments: JSON.parse(JSON.stringify(newSegments)),
      mode
    });
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);
  };

  const handleUndo = () => {
    if (historyIndex > 0) {
      const newIndex = historyIndex - 1;
      const state = history[newIndex];
      setSegments(state.segments);
      setEditMode(state.mode);
      setHistoryIndex(newIndex);
    }
  };

  const handleRedo = () => {
    if (historyIndex < history.length - 1) {
      const newIndex = historyIndex + 1;
      const state = history[newIndex];
      setSegments(state.segments);
      setEditMode(state.mode);
      setHistoryIndex(newIndex);
    }
  };

  // Handle file upload (New or Re-attach)
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const selectedFile = e.target.files[0];
      setFile(selectedFile);
      setFileName(selectedFile.name);

      // CASE 1: Re-attaching audio to existing session
      if (sessionId && segments.length > 0) {
        // Just link the file for the player, don't transcribe
        return;
      }

      // CASE 2: New Transcription
      const newSessionId = Date.now().toString();
      setSessionId(newSessionId);
      
      setProcessingState({ status: 'uploading', message: 'Cargando audio...' });
      
      try {
        setProcessingState({ status: 'transcribing', message: language === 'es' ? 'Transcribiendo y diarizando...' : 'Transkribatzen eta hizlariak identifikatzen...' });
        const transcript = await transcribeAudio(selectedFile, language);
        setSegments(transcript);
        
        // Init history
        setHistory([{ segments: transcript, mode: EditMode.RAW }]);
        setHistoryIndex(0);
        
        setProcessingState({ status: 'completed' });
      } catch (error) {
        setProcessingState({ status: 'error', message: language === 'es' ? 'Error en la transcripción.' : 'Errorea transkripzioan.' });
        console.error(error);
      }
    }
  };

  // Handle text updates from editor
  const handleSegmentChange = (id: string, newText: string) => {
    setSegments(prev => prev.map(seg => seg.id === id ? { ...seg, text: newText } : seg));
  };

  // Handle speaker updates from editor
  const handleSpeakerChange = (id: string, newSpeaker: string) => {
    setSegments(prev => prev.map(seg => seg.id === id ? { ...seg, speaker: newSpeaker } : seg));
  };

  // Delete a segment
  const handleDeleteSegment = (id: string) => {
    const newSegments = segments.filter(seg => seg.id !== id);
    setSegments(newSegments);
    addToHistory(newSegments, editMode);
  };

  // Merge segment with previous one
  const handleMergeSegment = (id: string) => {
    const index = segments.findIndex(s => s.id === id);
    if (index <= 0) return; // Can't merge first segment

    const prevSegment = segments[index - 1];
    const currentSegment = segments[index];

    // Create merged text
    const mergedText = `${prevSegment.text} ${currentSegment.text}`;
    
    // Create new segment list: update previous, remove current
    const newSegments = [...segments];
    newSegments[index - 1] = { ...prevSegment, text: mergedText };
    newSegments.splice(index, 1);

    setSegments(newSegments);
    addToHistory(newSegments, editMode);
  };

  // Called when user finishes editing a segment (onBlur)
  const handleSegmentBlur = () => {
    const currentHistoryItem = history[historyIndex];
    // Only add to history if content actually changed compared to current history tip
    if (currentHistoryItem && JSON.stringify(segments) !== JSON.stringify(currentHistoryItem.segments)) {
      addToHistory(segments, editMode);
    }
  };

  // Seek audio to timestamp
  const handleSegmentClick = (startTimeString: string) => {
    const parts = startTimeString.split(':').map(Number);
    if (parts.length === 2) {
      const seconds = parts[0] * 60 + parts[1];
      setSeekRequest(seconds);
    }
  };

  // AI Refinement Logic
  const handleRefine = async (mode: EditMode) => {
    if (mode === editMode) return;
    
    let message = '';
    if (language === 'es') {
      message = mode === EditMode.CLEANED ? 'Eliminando muletillas...' : 'Convirtiendo a estilo periodístico...';
    } else {
      message = mode === EditMode.CLEANED ? 'Betegarriak ezabatzen...' : 'Kazetaritza estilora bihurtzen...';
    }

    setProcessingState({ status: 'refining', message });
    
    try {
      const newSegments = await refineTranscript(segments, mode, language);
      setSegments(newSegments);
      setEditMode(mode);
      addToHistory(newSegments, mode);
      setProcessingState({ status: 'completed' });
    } catch (error) {
      setProcessingState({ status: 'error', message: 'Error al refinar el texto.' });
    }
  };

  const handleDownload = (format: 'txt' | 'json' | 'md') => {
    let content = '';
    const filename = `${fileName.split('.')[0] || 'transcripcion'}-${editMode.toLowerCase()}.${format}`;
    let type = 'text/plain';

    if (format === 'json') {
      content = JSON.stringify(segments, null, 2);
      type = 'application/json';
    } else if (format === 'txt') {
      content = segments.map(s => `[${s.startTime}] ${s.speaker}: ${s.text}`).join('\n\n');
    } else if (format === 'md') {
      content = segments.map(s => `**${s.speaker}** (${s.startTime})\n\n${s.text}`).join('\n\n');
    }

    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setShowDownloadMenu(false);
  };

  const renderLanding = () => (
    <div className="flex flex-col items-center justify-center min-h-screen bg-gradient-to-b from-gray-50 to-indigo-50/50 p-6">
      <div className="w-full max-w-5xl mx-auto flex flex-col md:flex-row gap-8 items-start">
        
        {/* Left: New Project */}
        <div className="bg-white p-8 md:p-12 rounded-2xl shadow-xl text-center w-full md:w-1/2 border border-indigo-50 flex flex-col items-center">
          <div className="flex justify-center mb-6 text-indigo-600">
            <UploadIcon />
          </div>
          <h1 className="text-3xl font-serif font-bold text-gray-900 mb-4">Chronicle AI</h1>
          <p className="text-gray-600 mb-6 text-lg">
            {language === 'es' 
              ? 'Sube tu entrevista. Obtén una transcripción diarizada, edita mientras escuchas y transforma el estilo al instante.'
              : 'Igo zure elkarrizketa. Lortu transkripzio diarizatua, editatu entzuten duzun bitartean eta eraldatu estiloa berehala.'}
          </p>
          
          {/* Language Selector */}
          <div className="mb-8 flex justify-center">
            <div className="inline-flex bg-gray-100 p-1 rounded-lg">
              <button
                onClick={() => setLanguage('es')}
                className={`px-4 py-2 rounded-md text-sm font-medium transition-all ${language === 'es' ? 'bg-white shadow text-indigo-600' : 'text-gray-500 hover:text-gray-900'}`}
              >
                Castellano
              </button>
              <button
                onClick={() => setLanguage('eu')}
                className={`px-4 py-2 rounded-md text-sm font-medium transition-all ${language === 'eu' ? 'bg-white shadow text-indigo-600' : 'text-gray-500 hover:text-gray-900'}`}
              >
                Euskera
              </button>
            </div>
          </div>

          <label className="relative cursor-pointer group block w-full">
            <div className="bg-indigo-600 text-white px-8 py-4 rounded-full font-medium text-lg shadow-lg group-hover:bg-indigo-700 transition-all transform group-hover:scale-105 active:scale-95 w-full">
               {language === 'es' ? 'Seleccionar Audio' : 'Hautatu Audioa'}
            </div>
            <input 
              type="file" 
              accept="audio/*" 
              onChange={handleFileChange} 
              className="hidden" 
            />
          </label>
          <p className="mt-4 text-xs text-gray-400">Soporta MP3, WAV, AAC</p>
        </div>

        {/* Right: Recent Projects */}
        {savedSessions.length > 0 && (
          <div className="w-full md:w-1/2 bg-white/50 backdrop-blur-sm rounded-2xl p-6 border border-gray-200 self-stretch flex flex-col">
            <h2 className="text-xl font-bold text-gray-800 mb-4 font-serif flex items-center gap-2">
              <ClockIcon />
              {language === 'es' ? 'Recientes' : 'Azkenak'}
            </h2>
            <div className="flex-grow overflow-y-auto space-y-3 max-h-[500px] pr-2">
              {savedSessions.map(session => (
                <div 
                  key={session.id}
                  onClick={() => loadSession(session)}
                  className="bg-white p-4 rounded-xl border border-gray-200 hover:border-indigo-300 hover:shadow-md transition-all cursor-pointer group flex justify-between items-center"
                >
                  <div>
                    <h3 className="font-medium text-gray-900 truncate max-w-[200px]">{session.name}</h3>
                    <div className="flex items-center gap-2 text-xs text-gray-500 mt-1">
                       <span>{new Date(session.date).toLocaleDateString()}</span>
                       <span>•</span>
                       <span className="uppercase">{session.language}</span>
                    </div>
                  </div>
                  <button 
                     onClick={(e) => deleteSession(e, session.id)}
                     className="text-gray-300 hover:text-red-500 p-2 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <TrashIcon />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  // Helpers for UI state
  const isProcessing = ['uploading', 'transcribing', 'refining'].includes(processingState.status);
  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;
  
  let progressPercentage = 0;
  if (processingState.status === 'uploading') progressPercentage = 15;
  else if (processingState.status === 'transcribing') progressPercentage = 45;
  else if (processingState.status === 'refining') progressPercentage = 80;
  else if (processingState.status === 'completed') progressPercentage = 100;

  if ((!file && !sessionId) && processingState.status === 'idle') return renderLanding();

  return (
    <div className="h-screen bg-paper flex flex-col overflow-hidden">
      
      {/* Sidebar Overlay */}
      {isSidebarOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/20 backdrop-blur-sm" onClick={() => setIsSidebarOpen(false)}></div>
          <div className="relative bg-white w-80 shadow-2xl h-full flex flex-col animate-[slideIn_0.3s_ease-out]">
            <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-gray-50">
               <h2 className="font-serif font-bold text-gray-800">Transcripciones</h2>
               <button onClick={() => setIsSidebarOpen(false)} className="p-2 text-gray-500 hover:bg-gray-200 rounded-full">
                 <XMarkIcon />
               </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {savedSessions.map(session => (
                <div 
                  key={session.id}
                  onClick={() => loadSession(session)}
                  className={`p-3 rounded-lg border cursor-pointer transition-all ${sessionId === session.id ? 'bg-indigo-50 border-indigo-200 ring-1 ring-indigo-200' : 'bg-white border-gray-200 hover:border-indigo-300'}`}
                >
                   <div className="font-medium text-gray-900 text-sm truncate">{session.name}</div>
                   <div className="text-xs text-gray-500 mt-1 flex justify-between">
                     <span>{new Date(session.date).toLocaleDateString()}</span>
                     <span className="uppercase bg-gray-100 px-1 rounded">{session.language}</span>
                   </div>
                </div>
              ))}
              {savedSessions.length === 0 && (
                <div className="text-center text-gray-400 text-sm py-8">No hay sesiones guardadas.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fixed Header */}
      <header className="absolute top-0 left-0 right-0 bg-white/90 backdrop-blur-md border-b border-gray-200 z-40 shadow-sm h-16">
        <div className="px-4 sm:px-6 h-full flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => setIsSidebarOpen(true)}
              className="p-2 -ml-2 rounded-md text-gray-500 hover:bg-gray-100 hover:text-indigo-600 transition-colors"
            >
              <MenuIcon />
            </button>

            <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center text-white font-serif font-bold">C</div>
            <span className="font-serif font-bold text-gray-800 text-lg hidden sm:block">Chronicle</span>
            
            {/* Language Badge */}
            <span className="px-2 py-0.5 bg-gray-100 text-gray-500 text-xs font-medium rounded uppercase ml-2">
              {language}
            </span>

            {/* Status Badge */}
            {isProcessing && (
              <span className="flex items-center gap-2 text-xs bg-indigo-50 text-indigo-700 px-3 py-1 rounded-full font-medium animate-pulse border border-indigo-100">
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-600"></span>
                {processingState.message}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-4">
            {/* History Controls */}
            <div className="hidden sm:flex items-center gap-1 border-r border-gray-200 pr-4 mr-1">
              <button 
                onClick={handleUndo}
                disabled={!canUndo || isProcessing}
                className={`p-2 rounded-md transition-colors ${canUndo && !isProcessing ? 'text-gray-600 hover:bg-gray-100 hover:text-indigo-600' : 'text-gray-300 cursor-not-allowed'}`}
                title="Deshacer"
              >
                <UndoIcon />
              </button>
              <button 
                onClick={handleRedo}
                disabled={!canRedo || isProcessing}
                className={`p-2 rounded-md transition-colors ${canRedo && !isProcessing ? 'text-gray-600 hover:bg-gray-100 hover:text-indigo-600' : 'text-gray-300 cursor-not-allowed'}`}
                title="Rehacer"
              >
                <RedoIcon />
              </button>
            </div>

            <div className="flex items-center gap-2 bg-gray-100 p-1 rounded-lg transition-opacity duration-200">
              <button
                onClick={() => handleRefine(EditMode.RAW)}
                disabled={isProcessing}
                className={`px-3 sm:px-4 py-2 rounded-md text-sm font-medium transition-all ${editMode === EditMode.RAW ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'} ${isProcessing ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <span className="hidden sm:inline">Original</span>
                <span className="sm:hidden">Orig.</span>
              </button>
              <button
                onClick={() => handleRefine(EditMode.CLEANED)}
                disabled={isProcessing || editMode === EditMode.CLEANED}
                className={`flex px-3 sm:px-4 py-2 rounded-md text-sm font-medium transition-all items-center gap-2 ${editMode === EditMode.CLEANED ? 'bg-white shadow text-indigo-600' : 'text-gray-500 hover:text-gray-700'} ${isProcessing ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                {editMode === EditMode.CLEANED && <CheckIcon />}
                <span className="hidden sm:inline">{language === 'es' ? 'Sin muletillas' : 'Garbia'}</span>
                <span className="sm:hidden">Limpio</span>
              </button>
              <button
                onClick={() => handleRefine(EditMode.JOURNALISTIC)}
                disabled={isProcessing || editMode === EditMode.JOURNALISTIC}
                className={`flex px-3 sm:px-4 py-2 rounded-md text-sm font-medium transition-all items-center gap-2 ${editMode === EditMode.JOURNALISTIC ? 'bg-white shadow text-indigo-600' : 'text-gray-500 hover:text-gray-700'} ${isProcessing ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <MagicIcon />
                <span className="hidden sm:inline">{language === 'es' ? 'Periodístico' : 'Kazetaritza'}</span>
                <span className="sm:hidden">Period.</span>
              </button>
            </div>

            {/* Download Dropdown */}
            <div className="relative">
              <button
                onClick={() => setShowDownloadMenu(!showDownloadMenu)}
                disabled={isProcessing}
                className={`p-2 rounded-md transition-colors text-gray-600 hover:bg-gray-100 hover:text-indigo-600 ${isProcessing ? 'opacity-50 cursor-not-allowed' : ''}`}
                title="Descargar"
              >
                <DownloadIcon />
              </button>
              
              {showDownloadMenu && (
                <>
                  <div 
                    className="fixed inset-0 z-40" 
                    onClick={() => setShowDownloadMenu(false)} 
                  />
                  <div className="absolute right-0 mt-2 w-40 bg-white rounded-md shadow-lg ring-1 ring-black ring-opacity-5 z-50 py-1">
                    <div className="px-4 py-2 text-xs text-gray-400 uppercase font-bold tracking-wider border-b border-gray-100">
                      Exportar como
                    </div>
                    <button
                      onClick={() => handleDownload('txt')}
                      className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
                    >
                      Texto plano (.txt)
                    </button>
                    <button
                      onClick={() => handleDownload('md')}
                      className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
                    >
                      Markdown (.md)
                    </button>
                    <button
                      onClick={() => handleDownload('json')}
                      className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
                    >
                      JSON (.json)
                    </button>
                  </div>
                </>
              )}
            </div>

            <button 
              onClick={() => { 
                if (window.confirm(language === 'es' ? '¿Estás seguro? Se cerrará la sesión actual.' : 'Ziur zaude? Uneko saioa itxiko da.')) {
                    resetApp();
                }
              }}
              disabled={isProcessing}
              className={`p-2 rounded-md transition-colors text-gray-500 hover:bg-red-50 hover:text-red-600 ml-2 ${isProcessing ? 'opacity-50 cursor-not-allowed' : ''}`}
              title={language === 'es' ? 'Nuevo Proyecto' : 'Proiektu Berria'}
            >
              <PlusIcon />
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="absolute bottom-0 left-0 w-full h-1 bg-gray-100 overflow-hidden">
          <div 
            className={`h-full bg-indigo-600 transition-all duration-700 ease-out ${isProcessing ? 'opacity-100' : 'opacity-0'}`}
            style={{ width: `${isProcessing ? progressPercentage : 0}%` }}
          >
             {isProcessing && (
               <div className="absolute inset-0 bg-white/30 w-full -translate-x-full animate-[shimmer_2s_infinite]" 
                    style={{ backgroundImage: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.5), transparent)' }}
               ></div>
             )}
          </div>
        </div>
      </header>

      {/* Main Content Area with Scroll */}
      <main className="flex-grow overflow-y-auto pt-16 scroll-smooth" id="main-scroll-container">
        
        {/* Re-attach Audio Banner */}
        {!file && sessionId && segments.length > 0 && (
          <div className="bg-orange-50 border-b border-orange-200 p-3 flex flex-col sm:flex-row items-center justify-center gap-3 text-sm text-orange-800 sticky top-0 z-30">
            <div className="flex items-center gap-2">
              <AlertIcon />
              <span>
                {language === 'es' 
                 ? `Audio desconectado (${fileName}). Selecciona el archivo original para escuchar.` 
                 : `Audio deskonektatua (${fileName}). Hautatu jatorrizko fitxategia entzuteko.`}
              </span>
            </div>
            <label className="cursor-pointer bg-white border border-orange-300 text-orange-700 px-3 py-1 rounded hover:bg-orange-100 transition-colors font-medium text-xs uppercase tracking-wide">
              {language === 'es' ? 'Reconectar Audio' : 'Konektatu Audioa'}
              <input type="file" accept="audio/*" onChange={handleFileChange} className="hidden" />
            </label>
          </div>
        )}

        {processingState.status === 'error' ? (
          <div className="flex flex-col items-center justify-center py-20 px-4 text-center h-full">
            <div className="bg-red-50 text-red-600 p-4 rounded-full mb-4">
               <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-8 h-8">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z" />
               </svg>
            </div>
            <h2 className="text-xl font-bold text-gray-900 mb-2">Ocurrió un error</h2>
            <p className="text-gray-600 max-w-md">{processingState.message}</p>
          </div>
        ) : (processingState.status === 'transcribing' || processingState.status === 'uploading') ? (
          <div className="flex flex-col items-center justify-center h-full">
             {/* Initial Loading State */}
             <div className="relative">
               <div className="animate-spin rounded-full h-16 w-16 border-4 border-gray-100 border-t-indigo-600"></div>
             </div>
             <h3 className="mt-6 text-lg font-medium text-gray-900">{processingState.message}</h3>
             <p className="text-gray-400 mt-2 text-sm">Esto puede tardar unos segundos...</p>
          </div>
        ) : (
          /* Editor View (Active or Dimmed during refinement) */
          <div className={`transition-opacity duration-500 ${processingState.status === 'refining' ? 'opacity-50 pointer-events-none grayscale-[0.3]' : 'opacity-100'}`}>
             <Editor 
               segments={segments} 
               onSegmentChange={handleSegmentChange}
               onSpeakerChange={handleSpeakerChange} 
               onSegmentClick={handleSegmentClick}
               onSegmentBlur={handleSegmentBlur}
               onDeleteSegment={handleDeleteSegment}
               onMergeSegment={handleMergeSegment}
               currentAudioTime={currentTime}
             />
          </div>
        )}
      </main>

      {/* Audio Player - Only visible if file is loaded */}
      <div className={!file || processingState.status === 'transcribing' || processingState.status === 'uploading' ? 'opacity-0 pointer-events-none' : 'opacity-100 transition-opacity duration-500'}>
        <AudioPlayer 
          file={file} 
          currentTime={currentTime}
          onTimeUpdate={setCurrentTime}
          onLoadedMetadata={() => {}}
          seekRequest={seekRequest}
        />
      </div>
      
      <style>{`
        @keyframes shimmer {
          100% { transform: translateX(100%); }
        }
        @keyframes slideIn {
          from { transform: translateX(-100%); }
          to { transform: translateX(0); }
        }
      `}</style>
    </div>
  );
};

export default App;