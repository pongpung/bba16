/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { 
  collection, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  doc, 
  query, 
  orderBy,
  getDocFromServer
} from 'firebase/firestore';
import { 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged, 
  signOut,
  User
} from 'firebase/auth';
import { db, auth } from './firebase';
import { 
  Users, 
  Plus, 
  Edit2, 
  Trash2, 
  Linkedin, 
  Facebook, 
  Instagram, 
  LogOut, 
  UserCircle,
  Filter,
  X,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Search,
  Bell,
  Check,
  UserPlus
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// --- Types ---

interface Student {
  id: string;
  name: string;
  section: 'A' | 'B';
  photoUrl: string;
  linkedin?: string;
  facebook?: string;
  instagram?: string;
  batch: string;
  year: string;
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

// --- Error Handling ---

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// --- Components ---

const ErrorBoundary = ({ children }: { children: React.ReactNode }) => {
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    const handleError = (event: ErrorEvent) => {
      try {
        const parsed = JSON.parse(event.message);
        if (parsed.error) {
          setHasError(true);
          setErrorMessage(`Database Error: ${parsed.error} (${parsed.operationType} at ${parsed.path})`);
        }
      } catch {
        // Not a JSON error we handled
      }
    };
    window.addEventListener('error', handleError);
    return () => window.removeEventListener('error', handleError);
  }, []);

  if (hasError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-red-50 p-4">
        <div className="bg-white p-6 rounded-2xl shadow-xl max-w-md w-full border border-red-100">
          <div className="flex items-center gap-3 text-red-600 mb-4">
            <AlertCircle size={32} />
            <h2 className="text-xl font-bold">Something went wrong</h2>
          </div>
          <p className="text-gray-600 mb-6">{errorMessage}</p>
          <button 
            onClick={() => window.location.reload()}
            className="w-full py-3 bg-red-600 text-white rounded-xl font-semibold hover:bg-red-700 transition-colors"
          >
            Reload Application
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

export default function App() {
  const [students, setStudents] = useState<Student[]>([]);
  const [requests, setRequests] = useState<Student[]>([]);
  const [user, setUser] = useState<User | null>(null);
  const [isAdminMode, setIsAdminMode] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loginForm, setLoginForm] = useState({ id: '', password: '' });
  const [filter, setFilter] = useState<'All' | 'A' | 'B'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'Students' | 'Requests'>('Students');
  const [showStudentModal, setShowStudentModal] = useState(false);
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [successMessage, setSuccessMessage] = useState('');
  const [formError, setFormError] = useState('');
  const [confirmModal, setConfirmModal] = useState<{
    show: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({
    show: false,
    title: '',
    message: '',
    onConfirm: () => {}
  });
  const [studentForm, setStudentForm] = useState<Partial<Student>>({
    name: '',
    section: 'A',
    photoUrl: '',
    linkedin: '',
    facebook: '',
    instagram: '',
    batch: 'BBA 16',
    year: '2025'
  });

  // --- Success Toast ---
  useEffect(() => {
    if (successMessage) {
      const timer = setTimeout(() => setSuccessMessage(''), 3000);
      return () => clearTimeout(timer);
    }
  }, [successMessage]);

  // --- Helper: Get Image URL ---
  const getStudentImage = (student: Student) => {
    if (student.photoUrl && student.photoUrl.trim() !== '') {
      return student.photoUrl;
    }
    // Fallback to LinkedIn if available
    if (student.linkedin) {
      try {
        const url = new URL(student.linkedin);
        const pathParts = url.pathname.split('/').filter(p => p);
        const username = pathParts[pathParts.length - 1];
        if (username) {
          return `https://unavatar.io/linkedin/${username}`;
        }
      } catch (e) {
        // Fallback to generic if URL parsing fails
      }
    }
    // Generic placeholder
    return `https://ui-avatars.com/api/?name=${encodeURIComponent(student.name)}&background=random&size=512`;
  };

  // --- Auth & Data ---

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const q = query(collection(db, 'students'), orderBy('name', 'asc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Student));
      setStudents(data);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'students');
    });

    // Connection test
    const testConnection = async () => {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error) {
        if (error instanceof Error && error.message.includes('the client is offline')) {
          console.error("Please check your Firebase configuration.");
        }
      }
    };
    testConnection();

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (isAdminMode && user) {
      const q = query(collection(db, 'requests'), orderBy('name', 'asc'));
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Student));
        setRequests(data);
      }, (error) => {
        handleFirestoreError(error, OperationType.LIST, 'requests');
      });
      return () => unsubscribe();
    }
  }, [isAdminMode, user]);

  // --- Handlers ---

  const handleAdminLogin = () => {
    setFormError('');
    if (loginForm.id === 'pizza' && loginForm.password === 'pizza') {
      setIsAdminMode(true);
      setShowLoginModal(false);
      setLoginForm({ id: '', password: '' });
      // Now prompt for real Firebase Auth if not already logged in
      if (!user) {
        const provider = new GoogleAuthProvider();
        signInWithPopup(auth, provider).catch(err => console.error("Auth failed:", err));
      }
    } else {
      setFormError("Invalid credentials! Use pizza/pizza.");
    }
  };

  const handleSaveStudent = async () => {
    setFormError('');
    if (!studentForm.name) {
      setFormError("Name is required!");
      return;
    }

    try {
      const dataToSave = {
        ...studentForm,
        photoUrl: studentForm.photoUrl || '', // Allow empty for fallback
        batch: studentForm.batch || 'BBA 16',
        year: studentForm.year || '2025'
      };

      if (showRequestModal) {
        await addDoc(collection(db, 'requests'), dataToSave);
        setSuccessMessage('Your request has been submitted for review!');
        setShowRequestModal(false);
      } else if (editingStudent) {
        await updateDoc(doc(db, 'students', editingStudent.id), dataToSave);
        setSuccessMessage('Student profile updated successfully!');
      } else {
        await addDoc(collection(db, 'students'), dataToSave);
        setSuccessMessage('New student added to directory!');
      }
      setShowStudentModal(false);
      setEditingStudent(null);
      setStudentForm({
        name: '',
        section: 'A',
        photoUrl: '',
        linkedin: '',
        facebook: '',
        instagram: '',
        batch: 'BBA 16',
        year: '2025'
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, showRequestModal ? 'requests' : 'students');
    }
  };

  const handleAcceptRequest = async (request: Student) => {
    try {
      const { id, ...data } = request;
      await addDoc(collection(db, 'students'), data);
      await deleteDoc(doc(db, 'requests', id));
      setSuccessMessage('Request accepted and added to directory!');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'students');
    }
  };

  const handleRejectRequest = async (id: string) => {
    setConfirmModal({
      show: true,
      title: 'Reject Request',
      message: 'Are you sure you want to reject this request?',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'requests', id));
          setSuccessMessage('Request rejected.');
          setConfirmModal(prev => ({ ...prev, show: false }));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, 'requests');
        }
      }
    });
  };

  const handleDeleteStudent = async (id: string) => {
    setConfirmModal({
      show: true,
      title: 'Delete Student',
      message: 'Are you sure you want to delete this student? This action cannot be undone.',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'students', id));
          setSuccessMessage('Student removed from directory.');
          setConfirmModal(prev => ({ ...prev, show: false }));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, 'students');
        }
      }
    });
  };

  const filteredStudents = students.filter(s => {
    const matchesSection = filter === 'All' || s.section === filter;
    const matchesSearch = s.name.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesSection && matchesSearch;
  });

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#FDFCFB] text-[#1A1A1A] font-sans selection:bg-orange-100">
        {/* --- Success Toast --- */}
        <AnimatePresence>
          {successMessage && (
            <motion.div 
              initial={{ opacity: 0, y: 50 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 50 }}
              className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 bg-gray-900 text-white px-6 py-3 rounded-2xl shadow-2xl flex items-center gap-3"
            >
              <CheckCircle2 size={20} className="text-green-400" />
              <span className="font-semibold">{successMessage}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* --- Header --- */}
        <header className="sticky top-0 z-40 bg-white/80 backdrop-blur-md border-b border-gray-100">
          <div className="max-w-7xl mx-auto px-4 h-20 flex items-center justify-between">
            {/* Left Edge: Admin/Login Icon */}
            <div className="w-12 flex justify-start">
              {isAdminMode ? (
                <button 
                  onClick={() => { signOut(auth); setIsAdminMode(false); setActiveTab('Students'); }}
                  className="p-2 text-gray-400 hover:text-red-600 transition-colors"
                  title="Logout"
                >
                  <LogOut size={24} />
                </button>
              ) : (
                <button 
                  onClick={() => setShowLoginModal(true)}
                  className="p-2 text-gray-400 hover:text-orange-600 transition-colors"
                  title="Admin Login"
                >
                  <UserCircle size={24} />
                </button>
              )}
            </div>

            {/* Middle: Logo */}
            <div className="flex-1 flex justify-center">
              <div className="w-14 h-14 bg-orange-600 rounded-xl overflow-hidden flex items-center justify-center text-white shadow-lg shadow-orange-100">
                <img 
                  src="https://ais-dev-4co7va4d7i3qyhxymcuk3l-348471894839.asia-east1.run.app/logo.png" 
                  alt="BBA 16 Logo" 
                  className="w-full h-full object-cover rounded-xl"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    // Fallback to icon if image fails to load
                    e.currentTarget.style.display = 'none';
                    e.currentTarget.parentElement?.classList.add('p-2');
                    const icon = document.createElement('div');
                    icon.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-users"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>';
                    e.currentTarget.parentElement?.appendChild(icon.firstChild!);
                  }}
                />
              </div>
            </div>

            {/* Right Edge: Add Request Icon */}
            <div className="w-12 flex justify-end">
              <button 
                onClick={() => { setShowRequestModal(true); setShowStudentModal(true); }}
                className="p-2 text-gray-400 hover:text-orange-600 transition-colors"
                title="Add Profile"
              >
                <UserPlus size={24} />
              </button>
            </div>
          </div>
        </header>

        <main className="max-w-7xl mx-auto px-4 py-12">
          {/* --- Admin Controls (Moved from Nav) --- */}
          {isAdminMode && user && (
            <div className="mb-12 p-6 bg-white border border-gray-100 rounded-[2rem] shadow-sm flex flex-wrap items-center justify-between gap-6">
              <div className="flex bg-gray-100 p-1 rounded-full">
                <button 
                  onClick={() => setActiveTab('Students')}
                  className={`px-6 py-2 rounded-full text-sm font-bold transition-all ${activeTab === 'Students' ? 'bg-white text-orange-600 shadow-sm' : 'text-gray-400'}`}
                >
                  Directory
                </button>
                <button 
                  onClick={() => setActiveTab('Requests')}
                  className={`px-6 py-2 rounded-full text-sm font-bold transition-all relative ${activeTab === 'Requests' ? 'bg-white text-orange-600 shadow-sm' : 'text-gray-400'}`}
                >
                  Requests
                  {requests.length > 0 && (
                    <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white text-[10px] flex items-center justify-center rounded-full border-2 border-white">
                      {requests.length}
                    </span>
                  )}
                </button>
              </div>
              <button 
                onClick={() => { setShowStudentModal(true); setEditingStudent(null); setShowRequestModal(false); }}
                className="flex items-center gap-2 px-6 py-3 bg-orange-600 text-white rounded-full font-bold hover:bg-orange-700 transition-all shadow-lg shadow-orange-200"
              >
                <Plus size={20} />
                <span>Add New Student</span>
              </button>
            </div>
          )}

          {/* --- Search & Filters --- */}
          <div className="mb-12 space-y-8">
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
              <div>
                <h2 className="text-4xl font-bold mb-2">
                  {isAdminMode && activeTab === 'Requests' ? 'Pending Requests' : 'BBA 16'}
                </h2>
                <p className="text-gray-500 mb-4">Department of BBA General • Section A & B</p>
                
                <div className="flex items-center gap-4">
                  <div className="px-4 py-2 bg-white border border-gray-100 rounded-2xl shadow-sm">
                    <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block">Total Students</span>
                    <span className="text-xl font-bold text-gray-900">{students.length}</span>
                  </div>
                  <div className="px-4 py-2 bg-orange-50 border border-orange-100 rounded-2xl shadow-sm">
                    <span className="text-xs font-bold text-orange-400 uppercase tracking-wider block">Visible</span>
                    <span className="text-xl font-bold text-orange-600">{filteredStudents.length}</span>
                  </div>
                </div>
              </div>
              
              <div className="flex flex-col sm:flex-row items-center gap-4 w-full lg:w-auto">
                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                  <input 
                    type="text" 
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search students..."
                    className="w-full pl-12 pr-6 py-3 bg-white border border-gray-100 rounded-2xl focus:ring-2 focus:ring-orange-600 outline-none shadow-sm"
                  />
                </div>
                <div className="flex bg-gray-100 p-1 rounded-2xl w-full sm:w-auto">
                  {(['All', 'A', 'B'] as const).map((s) => (
                    <button
                      key={s}
                      onClick={() => setFilter(s)}
                      className={`flex-1 sm:flex-none px-6 py-2.5 rounded-xl font-semibold transition-all ${
                        filter === s 
                          ? 'bg-white text-orange-600 shadow-sm' 
                          : 'text-gray-500 hover:text-gray-700'
                      }`}
                    >
                      {s === 'All' ? 'All' : `Sec ${s}`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* --- Grid / Requests --- */}
          {isAdminMode && activeTab === 'Requests' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              <AnimatePresence mode="popLayout">
                {requests.map((req) => (
                  <motion.div
                    key={req.id}
                    layout
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    className="bg-white p-6 rounded-[2rem] border border-gray-100 shadow-sm flex items-center gap-4"
                  >
                    <img 
                      src={getStudentImage(req)} 
                      alt={req.name} 
                      className="w-16 h-16 rounded-2xl object-cover border border-gray-100"
                      referrerPolicy="no-referrer"
                    />
                    <div className="flex-1 min-w-0">
                      <h4 className="font-bold truncate">{req.name}</h4>
                      <p className="text-xs text-gray-400 uppercase tracking-wider">Section {req.section}</p>
                    </div>
                    <div className="flex gap-2">
                      <button 
                        onClick={() => handleAcceptRequest(req)}
                        className="p-2 bg-green-50 text-green-600 rounded-full hover:bg-green-100 transition-colors"
                        title="Accept"
                      >
                        <Check size={18} />
                      </button>
                      <button 
                        onClick={() => handleRejectRequest(req.id)}
                        className="p-2 bg-red-50 text-red-600 rounded-full hover:bg-red-100 transition-colors"
                        title="Reject"
                      >
                        <X size={18} />
                      </button>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
              {requests.length === 0 && (
                <div className="col-span-full text-center py-12 bg-gray-50 rounded-[2rem] border-2 border-dashed border-gray-200">
                  <p className="text-gray-400 font-medium">No pending requests</p>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
              <AnimatePresence mode="popLayout">
                {filteredStudents.map((student) => (
                  <motion.div
                    layout
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    key={student.id}
                    className="group relative bg-white rounded-[2rem] overflow-hidden border border-gray-100 hover:border-orange-200 transition-all hover:shadow-2xl hover:shadow-orange-100/50"
                  >
                    <div className="aspect-[4/5] relative overflow-hidden">
                      <img 
                        src={getStudentImage(student)} 
                        alt={student.name}
                        className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110"
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-60 group-hover:opacity-80 transition-opacity" />
                      
                      <div className="absolute top-4 right-4">
                        <span className="px-3 py-1 bg-white/90 backdrop-blur-md rounded-full text-[10px] font-bold uppercase tracking-wider text-orange-600">
                          Section {student.section}
                        </span>
                      </div>

                      <div className="absolute bottom-6 left-6 right-6">
                        <h3 className="text-xl font-bold text-white mb-3 leading-tight">{student.name}</h3>
                        <div className="flex items-center gap-3">
                          {student.linkedin && (
                            <a href={student.linkedin} target="_blank" rel="noopener noreferrer" className="w-8 h-8 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center text-white hover:bg-orange-600 transition-colors">
                              <Linkedin size={16} />
                            </a>
                          )}
                          {student.facebook && (
                            <a href={student.facebook} target="_blank" rel="noopener noreferrer" className="w-8 h-8 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center text-white hover:bg-orange-600 transition-colors">
                              <Facebook size={16} />
                            </a>
                          )}
                          {student.instagram && (
                            <a href={student.instagram} target="_blank" rel="noopener noreferrer" className="w-8 h-8 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center text-white hover:bg-orange-600 transition-colors">
                              <Instagram size={16} />
                            </a>
                          )}
                        </div>
                      </div>

                      {isAdminMode && user && (
                        <div className="absolute top-4 left-4 flex gap-2 opacity-100 sm:opacity-0 group-hover:opacity-100 transition-opacity">
                          <button 
                            onClick={() => { setEditingStudent(student); setStudentForm(student); setShowStudentModal(true); setShowRequestModal(false); }}
                            className="p-2 bg-white rounded-full text-gray-700 hover:text-orange-600 shadow-lg transition-transform hover:scale-110"
                            title="Edit Student"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button 
                            onClick={() => handleDeleteStudent(student.id)}
                            className="p-2 bg-white rounded-full text-gray-700 hover:text-red-600 shadow-lg transition-transform hover:scale-110"
                            title="Delete Student"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      )}
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}

          {filteredStudents.length === 0 && activeTab === 'Students' && (
            <div className="text-center py-24">
              <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-6 text-gray-400">
                <Users size={32} />
              </div>
              <h3 className="text-xl font-bold text-gray-900">No students found</h3>
              <p className="text-gray-500">Try changing the filter or search query.</p>
            </div>
          )}
        </main>

        {/* --- Modals --- */}

        {/* Admin Login Modal */}
        <AnimatePresence>
          {showLoginModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowLoginModal(false)}
                className="absolute inset-0 bg-black/60 backdrop-blur-sm" 
              />
              <motion.div 
                initial={{ scale: 0.9, opacity: 0, y: 20 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 20 }}
                className="relative bg-white w-full max-w-md rounded-[2.5rem] p-10 shadow-2xl overflow-hidden"
              >
                <div className="absolute top-0 left-0 w-full h-2 bg-orange-600" />
                <h2 className="text-3xl font-bold mb-2">Admin Access</h2>
                <p className="text-gray-500 mb-8">Enter your credentials to manage the directory.</p>
                
                <div className="space-y-4">
                  {formError && (
                    <div className="p-4 bg-red-50 text-red-600 rounded-2xl text-sm font-medium flex items-center gap-2">
                      <AlertCircle size={18} />
                      {formError}
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-2 ml-1">User ID</label>
                    <input 
                      type="text" 
                      value={loginForm.id}
                      onChange={e => setLoginForm({...loginForm, id: e.target.value})}
                      className="w-full px-6 py-4 bg-gray-50 border-none rounded-2xl focus:ring-2 focus:ring-orange-600 transition-all outline-none"
                      placeholder="Enter ID"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-2 ml-1">Password</label>
                    <input 
                      type="password" 
                      value={loginForm.password}
                      onChange={e => setLoginForm({...loginForm, password: e.target.value})}
                      className="w-full px-6 py-4 bg-gray-50 border-none rounded-2xl focus:ring-2 focus:ring-orange-600 transition-all outline-none"
                      placeholder="••••••••"
                    />
                  </div>
                  <button 
                    onClick={handleAdminLogin}
                    className="w-full py-4 bg-orange-600 text-white rounded-2xl font-bold text-lg hover:bg-orange-700 transition-all shadow-lg shadow-orange-200 mt-4"
                  >
                    Unlock Admin Mode
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Student Form Modal */}
        <AnimatePresence>
          {showStudentModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowStudentModal(false)}
                className="absolute inset-0 bg-black/60 backdrop-blur-sm" 
              />
              <motion.div 
                initial={{ scale: 0.9, opacity: 0, y: 20 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 20 }}
                className="relative bg-white w-full max-w-2xl rounded-[2.5rem] p-10 shadow-2xl max-h-[90vh] overflow-y-auto"
              >
                <div className="flex items-center justify-between mb-8">
                  <h2 className="text-3xl font-bold">
                    {showRequestModal ? 'Submit Profile Request' : (editingStudent ? 'Edit Student' : 'Add New Student')}
                  </h2>
                  <button onClick={() => setShowStudentModal(false)} className="p-2 hover:bg-gray-100 rounded-full transition-colors">
                    <X size={24} />
                  </button>
                </div>

                {showRequestModal && (
                  <div className="mb-8 p-4 bg-orange-50 rounded-2xl border border-orange-100 text-sm text-orange-800">
                    <p className="font-semibold mb-1">Request Submission</p>
                    <p>Your details will be reviewed by the admin before appearing in the directory. Please provide accurate information.</p>
                  </div>
                )}

                {formError && (
                  <div className="mb-8 p-4 bg-red-50 text-red-600 rounded-2xl text-sm font-medium flex items-center gap-2">
                    <AlertCircle size={18} />
                    {formError}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-2 ml-1">Full Name</label>
                    <input 
                      type="text" 
                      value={studentForm.name}
                      onChange={e => setStudentForm({...studentForm, name: e.target.value})}
                      className="w-full px-6 py-4 bg-gray-50 border-none rounded-2xl focus:ring-2 focus:ring-orange-600 outline-none"
                      placeholder="Student Name"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-2 ml-1">Section</label>
                    <select 
                      value={studentForm.section}
                      onChange={e => setStudentForm({...studentForm, section: e.target.value as 'A' | 'B'})}
                      className="w-full px-6 py-4 bg-gray-50 border-none rounded-2xl focus:ring-2 focus:ring-orange-600 outline-none appearance-none"
                    >
                      <option value="A">Section A</option>
                      <option value="B">Section B</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-2 ml-1">Photo URL (Optional)</label>
                    <input 
                      type="url" 
                      value={studentForm.photoUrl}
                      onChange={e => setStudentForm({...studentForm, photoUrl: e.target.value})}
                      className="w-full px-6 py-4 bg-gray-50 border-none rounded-2xl focus:ring-2 focus:ring-orange-600 outline-none"
                      placeholder="https://..."
                    />
                    <p className="text-[10px] text-gray-400 mt-1 ml-1 uppercase tracking-wider">Leave empty to use LinkedIn image</p>
                  </div>

                  <div className="md:col-span-2">
                    <h3 className="text-sm font-bold text-gray-900 mt-4 mb-4 border-b pb-2">Batch Info</h3>
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-2 ml-1">Batch Name</label>
                    <input 
                      type="text" 
                      value={studentForm.batch}
                      onChange={e => setStudentForm({...studentForm, batch: e.target.value})}
                      className="w-full px-6 py-4 bg-gray-50 border-none rounded-2xl focus:ring-2 focus:ring-orange-600 outline-none"
                      placeholder="BBA 16"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-2 ml-1">Year</label>
                    <input 
                      type="text" 
                      value={studentForm.year}
                      onChange={e => setStudentForm({...studentForm, year: e.target.value})}
                      className="w-full px-6 py-4 bg-gray-50 border-none rounded-2xl focus:ring-2 focus:ring-orange-600 outline-none"
                      placeholder="2025"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <h3 className="text-sm font-bold text-gray-900 mt-4 mb-4 border-b pb-2">Social Links (Optional)</h3>
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-2 ml-1">LinkedIn</label>
                    <input 
                      type="url" 
                      value={studentForm.linkedin}
                      onChange={e => setStudentForm({...studentForm, linkedin: e.target.value})}
                      className="w-full px-6 py-4 bg-gray-50 border-none rounded-2xl focus:ring-2 focus:ring-orange-600 outline-none"
                      placeholder="https://linkedin.com/in/..."
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-2 ml-1">Facebook</label>
                    <input 
                      type="url" 
                      value={studentForm.facebook}
                      onChange={e => setStudentForm({...studentForm, facebook: e.target.value})}
                      className="w-full px-6 py-4 bg-gray-50 border-none rounded-2xl focus:ring-2 focus:ring-orange-600 outline-none"
                      placeholder="https://facebook.com/..."
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-2 ml-1">Instagram</label>
                    <input 
                      type="url" 
                      value={studentForm.instagram}
                      onChange={e => setStudentForm({...studentForm, instagram: e.target.value})}
                      className="w-full px-6 py-4 bg-gray-50 border-none rounded-2xl focus:ring-2 focus:ring-orange-600 outline-none"
                      placeholder="https://instagram.com/..."
                    />
                  </div>
                </div>

                <div className="mt-10 flex gap-4">
                  <button 
                    onClick={handleSaveStudent}
                    className="flex-1 py-4 bg-orange-600 text-white rounded-2xl font-bold text-lg hover:bg-orange-700 transition-all shadow-lg shadow-orange-200"
                  >
                    {showRequestModal ? 'Submit Request' : (editingStudent ? 'Update Profile' : 'Add to Directory')}
                  </button>
                  <button 
                    onClick={() => setShowStudentModal(false)}
                    className="px-8 py-4 bg-gray-100 text-gray-600 rounded-2xl font-bold hover:bg-gray-200 transition-all"
                  >
                    Cancel
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* --- Footer --- */}
        <footer className="bg-white border-t border-gray-100 py-12 mt-24">
          <div className="max-w-7xl mx-auto px-4 text-center">
            <h3 className="text-xl font-bold text-gray-900 mb-4">BBA 16</h3>
            <div className="flex items-center justify-center gap-6 mb-8">
              <a 
                href="https://www.facebook.com/share/1DPrV8vYDi/" 
                target="_blank" 
                rel="noopener noreferrer"
                className="w-10 h-10 rounded-full bg-gray-50 flex items-center justify-center text-gray-400 hover:bg-orange-50 hover:text-orange-600 transition-all"
              >
                <Facebook size={20} />
              </a>
              <a 
                href="https://www.instagram.com/bupbba16?igsh=MXM4aHc2amxjcGJ1NA==" 
                target="_blank" 
                rel="noopener noreferrer"
                className="w-10 h-10 rounded-full bg-gray-50 flex items-center justify-center text-gray-400 hover:bg-orange-50 hover:text-orange-600 transition-all"
              >
                <Instagram size={20} />
              </a>
            </div>
            <div className="pt-8 border-t border-gray-50">
              <p className="text-xs font-bold uppercase tracking-widest text-gray-400">
                Designed and made by
              </p>
              <p className="text-sm font-bold text-gray-900 mt-1">
                Md. Zamiur Rahman
              </p>
            </div>
          </div>
        </footer>
        {/* Confirmation Modal */}
        <AnimatePresence>
          {confirmModal.show && (
            <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setConfirmModal(prev => ({ ...prev, show: false }))}
                className="absolute inset-0 bg-black/60 backdrop-blur-sm" 
              />
              <motion.div 
                initial={{ scale: 0.9, opacity: 0, y: 20 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 20 }}
                className="relative bg-white w-full max-w-md rounded-[2.5rem] p-10 shadow-2xl overflow-hidden"
              >
                <div className="flex items-center gap-3 text-red-600 mb-4">
                  <AlertCircle size={32} />
                  <h2 className="text-2xl font-bold">{confirmModal.title}</h2>
                </div>
                <p className="text-gray-500 mb-8">{confirmModal.message}</p>
                
                <div className="flex gap-4">
                  <button 
                    onClick={() => setConfirmModal(prev => ({ ...prev, show: false }))}
                    className="flex-1 py-4 bg-gray-100 text-gray-600 rounded-2xl font-bold hover:bg-gray-200 transition-all"
                  >
                    Cancel
                  </button>
                  <button 
                    onClick={confirmModal.onConfirm}
                    className="flex-1 py-4 bg-red-600 text-white rounded-2xl font-bold hover:bg-red-700 transition-all shadow-lg shadow-red-200"
                  >
                    Confirm
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    </ErrorBoundary>
  );
}
