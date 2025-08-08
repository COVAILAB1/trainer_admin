import React, { useState, useEffect, useRef, useCallback } from 'react';
import ApiService from '../services/ApiService';

const UserList = ({ token, onSelectUser, onTrackAll }) => {
  const [users, setUsers] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [newUser, setNewUser] = useState({
    username: '',
    password: '',
    name: '',
    email: '',
    number: '',
    isAdmin: false,
  });
  const [editingUser, setEditingUser] = useState(null);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isStatusLoading, setIsStatusLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [showAddUserForm, setShowAddUserForm] = useState(false);
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
  const [formErrors, setFormErrors] = useState({});

  // Use refs to store interval IDs for cleanup
  const statusUpdateInterval = useRef(null);
  const componentMounted = useRef(true);
  const isInitialLoad = useRef(true);

  // Toast notification function
  const showToast = (message, type = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast({ show: false, message: '', type: 'success' }), 4000);
  };

  // Form validation function
  const validateForm = (userData, isEditing = false) => {
    const errors = {};
    
    if (!userData.username || userData.username.length < 3) {
      errors.username = 'Username must be at least 3 characters';
    } else if (!/^[a-zA-Z0-9_]+$/.test(userData.username)) {
      errors.username = 'Only letters, numbers, and underscores allowed';
    }
    
    if (!isEditing && (!userData.password || userData.password.length < 8)) {
      errors.password = 'Password must be at least 8 characters';
    } else if (!isEditing && !/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(userData.password)) {
      errors.password = 'Password must contain uppercase, lowercase, and number';
    }
    
    if (!userData.name || userData.name.trim().length === 0) {
      errors.name = 'Name is required';
    }
    
    if (!userData.email) {
      errors.email = 'Email is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userData.email)) {
      errors.email = 'Please provide a valid email address';
    }
    
    if (!userData.number) {
      errors.number = 'Phone number is required';
    } else if (!/^\+?[\d\s\-\(\)]{10,}$/.test(userData.number)) {
      errors.number = 'Please provide a valid phone number';
    }
    
    return errors;
  };

  // Memoized function to merge users with statuses
  const mergeUsersWithStatuses = useCallback((userData, statusData) => {
    return userData.map((user) => {
      const statusObj = statusData.find((status) => status._id === user._id);
      return {
        ...user,
        status: statusObj ? statusObj.status || 'offline' : 'offline',
      };
    });
  }, []);

  // Optimized status fetching with better error handling
  const fetchUserStatuses = useCallback(async () => {
    if (!componentMounted.current) return;
    
    try {
      setIsStatusLoading(true);
      const statusData = await ApiService.getUserStatuses(token);
      
      if (componentMounted.current) {
        setStatuses(statusData);
        setLastUpdated(new Date());
        setError('');

        // Update users with new statuses efficiently
        setUsers((prevUsers) => {
          if (prevUsers.length === 0) return prevUsers;
          return mergeUsersWithStatuses(prevUsers, statusData);
        });
      }
    } catch (e) {
      console.log('Status fetch error (non-critical):', e.message);
      if (componentMounted.current && isInitialLoad.current) {
        setError(`Warning: ${e.message || 'Failed to fetch user statuses'}`);
      }
    } finally {
      if (componentMounted.current) {
        setIsStatusLoading(false);
      }
    }
  }, [token, mergeUsersWithStatuses]);

  // Main data fetching function with better loading states
  const fetchUsersAndStatuses = useCallback(async (showLoader = true) => {
    if (showLoader) setIsLoading(true);
    
    try {
      const userData = await ApiService.getUsers(token);
      
      if (!componentMounted.current) return;
      
      let statusData = [];
      try {
        statusData = await ApiService.getUserStatuses(token);
      } catch (statusError) {
        console.log('Status fetch failed during initial load:', statusError.message);
      }

      if (componentMounted.current) {
        const mergedUsers = mergeUsersWithStatuses(userData, statusData);
        
        setUsers(mergedUsers);
        setStatuses(statusData);
        setLastUpdated(new Date());
        setError('');
        
        console.log('Data loaded successfully:', { 
          users: userData.length, 
          statuses: statusData.length 
        });
      }
    } catch (e) {
      console.error('Critical error fetching users:', e);
      if (componentMounted.current) {
        setError(e.message || 'Failed to fetch users');
        setUsers([]);
      }
    } finally {
      if (componentMounted.current) {
        setIsLoading(false);
        isInitialLoad.current = false;
      }
    }
  }, [token, mergeUsersWithStatuses]);

  // Setup intervals and initial data loading
  useEffect(() => {
    let mounted = true;
    componentMounted.current = true;

    fetchUsersAndStatuses(true);

    const setupStatusPolling = () => {
      if (statusUpdateInterval.current) {
        clearInterval(statusUpdateInterval.current);
      }
      
      statusUpdateInterval.current = setInterval(() => {
        if (mounted && componentMounted.current) {
          fetchUserStatuses();
        }
      }, 2000);
    };

    const pollTimeout = setTimeout(setupStatusPolling, 1000);

    return () => {
      mounted = false;
      componentMounted.current = false;
      clearTimeout(pollTimeout);
      if (statusUpdateInterval.current) {
        clearInterval(statusUpdateInterval.current);
      }
    };
  }, [token, fetchUsersAndStatuses, fetchUserStatuses]);

  // Manual refresh function
  const handleRefresh = useCallback(() => {
    fetchUsersAndStatuses(true);
  }, [fetchUsersAndStatuses]);

  // Track All functionality
  const handleTrackAll = useCallback(() => {
    const nonAdminUsers = users.filter(user => !user.isAdmin);
    const userIds = nonAdminUsers.map(user => user._id);
    
    if (userIds.length === 0) {
      showToast('No non-admin users available to track', 'warning');
      return;
    }
    
    if (onTrackAll) {
      onTrackAll(userIds, nonAdminUsers);
      showToast(`Started tracking ${userIds.length} users`, 'success');
    }
  }, [users, onTrackAll]);

  // User management functions with validation
  const handleAddUser = async () => {
    const errors = validateForm(newUser);
    setFormErrors(errors);
    
    if (Object.keys(errors).length > 0) {
      showToast('Please fix form errors before submitting', 'error');
      return;
    }

    setIsLoading(true);
    setError('');
    
    try {
      await ApiService.addUser(newUser, token);
      
      await fetchUsersAndStatuses(false);
      
      setNewUser({ 
        username: '', 
        password: '', 
        name: '', 
        email: '', 
        number: '', 
        isAdmin: false 
      });
      setFormErrors({});
      setShowAddUserForm(false);
      showToast('User added successfully', 'success');
    } catch (e) {
      setError(e.message || 'Failed to add user');
      showToast(e.message || 'Failed to add user', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpdateUser = async () => {
    const errors = validateForm(editingUser, true);
    setFormErrors(errors);
    
    if (Object.keys(errors).length > 0) {
      showToast('Please fix form errors before submitting', 'error');
      return;
    }
    
    setIsLoading(true);
    setError('');
    
    try {
      await ApiService.updateUser(editingUser._id, editingUser, token);
      
      await fetchUsersAndStatuses(false);
      setEditingUser(null);
      setFormErrors({});
      showToast('User updated successfully', 'success');
    } catch (e) {
      setError(e.message || 'Failed to update user');
      showToast(e.message || 'Failed to update user', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteUser = async (userId) => {
    if (!window.confirm('Are you sure you want to delete this user? This action cannot be undone.')) {
      return;
    }
    
    setIsLoading(true);
    setError('');
    
    try {
      await ApiService.deleteUser(userId, token);
      
      await fetchUsersAndStatuses(false);
      showToast('User deleted successfully', 'success');
    } catch (e) {
      setError(e.message || 'Failed to delete user');
      showToast(e.message || 'Failed to delete user', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  // Status badge styling function
  const getStatusBadge = (status) => {
    const statusLower = status?.toLowerCase() || 'offline';
    let badgeClass = 'inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold shadow-sm transition-all duration-200 ';
    
    switch (statusLower) {
      case 'foreground':
        badgeClass += 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-600/20';
        break;
      case 'background':
        badgeClass += 'bg-amber-100 text-amber-800 ring-1 ring-amber-600/20';
        break;
      case 'offline':
      default:
        badgeClass += 'bg-slate-100 text-slate-700 ring-1 ring-slate-600/20';
    }
    
    return badgeClass;
  };

  // Status formatting function
  const formatStatus = (status) => {
    if (!status) return 'Offline';
    
    switch (status.toLowerCase()) {
      case 'foreground':
        return 'Active';
      case 'background':
        return 'Background';
      case 'offline':
        return 'Offline';
      default:
        return 'Offline';
    }
  };

  // Get statistics
  const getStats = () => {
    const totalUsers = users.length;
    const activeUsers = users.filter(u => u.status?.toLowerCase() === 'foreground').length;
    const adminUsers = users.filter(u => u.isAdmin).length;
    const onlineUsers = users.filter(u => u.status?.toLowerCase() !== 'offline').length;
    
    return { totalUsers, activeUsers, adminUsers, onlineUsers };
  };

  const stats = getStats();

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50 p-4 lg:p-8">
      {/* Toast Notification */}
      {toast.show && (
        <div className={`fixed top-4 right-4 z-50 px-6 py-4 rounded-lg shadow-lg transform transition-all duration-300 ${
          toast.type === 'success' ? 'bg-emerald-500 text-white' :
          toast.type === 'error' ? 'bg-red-500 text-white' :
          'bg-amber-500 text-white'
        }`}>
          <div className="flex items-center">
            {toast.type === 'success' && (
              <svg className="w-5 h-5 mr-2" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
              </svg>
            )}
            {toast.type === 'error' && (
              <svg className="w-5 h-5 mr-2" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
              </svg>
            )}
            {toast.type === 'warning' && (
              <svg className="w-5 h-5 mr-2" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
              </svg>
            )}
            <span className="font-medium">{toast.message}</span>
          </div>
        </div>
      )}

      <div className="max-w-7xl mx-auto">
        {/* Header Section */}
        <div className="bg-white rounded-2xl shadow-xl p-8 mb-8">
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-8">
            <div>
              <h1 className="text-4xl font-bold text-gray-900 mb-2">User Management</h1>
              <p className="text-gray-600">Manage users, track activities, and monitor statuses in real-time</p>
            </div>
            <div className="flex items-center space-x-4 mt-4 lg:mt-0">
              {lastUpdated && (
                <div className="flex items-center space-x-2 text-sm text-gray-500 bg-gray-50 px-3 py-2 rounded-lg">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
                  </svg>
                  <span>Updated: {lastUpdated.toLocaleTimeString()}</span>
                  {isStatusLoading && (
                    <div className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                  )}
                </div>
              )}
              <button
                onClick={handleRefresh}
                disabled={isLoading}
                className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 flex items-center space-x-2 shadow-lg hover:shadow-xl transform hover:-translate-y-0.5"
              >
                <svg className={`w-5 h-5 ${isLoading ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/>
                </svg>
                <span>{isLoading ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            </div>
          </div>

          {/* Statistics Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="bg-gradient-to-r from-blue-500 to-blue-600 text-white p-6 rounded-xl shadow-lg">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-blue-100 text-sm font-medium">Total Users</p>
                  <p className="text-3xl font-bold">{stats.totalUsers}</p>
                </div>
                <div className="bg-blue-400 bg-opacity-30 p-3 rounded-lg">
                  <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M9 6a3 3 0 11-6 0 3 3 0 016 0zM17 6a3 3 0 11-6 0 3 3 0 016 0zM12.93 17c.046-.327.07-.66.07-1a6.97 6.97 0 00-1.5-4.33A5 5 0 0119 16v1h-6.07zM6 11a5 5 0 015 5v1H1v-1a5 5 0 015-5z"/>
                  </svg>
                </div>
              </div>
            </div>

            <div className="bg-gradient-to-r from-emerald-500 to-emerald-600 text-white p-6 rounded-xl shadow-lg">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-emerald-100 text-sm font-medium">Active Users</p>
                  <p className="text-3xl font-bold">{stats.activeUsers}</p>
                </div>
                <div className="bg-emerald-400 bg-opacity-30 p-3 rounded-lg">
                  <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd"/>
                  </svg>
                </div>
              </div>
            </div>

            <div className="bg-gradient-to-r from-amber-500 to-amber-600 text-white p-6 rounded-xl shadow-lg">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-amber-100 text-sm font-medium">Online Users</p>
                  <p className="text-3xl font-bold">{stats.onlineUsers}</p>
                </div>
                <div className="bg-amber-400 bg-opacity-30 p-3 rounded-lg">
                  <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd"/>
                  </svg>
                </div>
              </div>
            </div>

            <div className="bg-gradient-to-r from-purple-500 to-purple-600 text-white p-6 rounded-xl shadow-lg">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-purple-100 text-sm font-medium">Admin Users</p>
                  <p className="text-3xl font-bold">{stats.adminUsers}</p>
                </div>
                <div className="bg-purple-400 bg-opacity-30 p-3 rounded-lg">
                  <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M2.166 4.999A11.954 11.954 0 0010 1.944 11.954 11.954 0 0017.834 5c.11.65.166 1.32.166 2.001 0 5.225-3.34 9.67-8 11.317C5.34 16.67 2 12.225 2 7c0-.682.057-1.35.166-2.001zm11.541 3.708a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd"/>
                  </svg>
                </div>
              </div>
            </div>
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 mb-6">
            <div className="flex">
              <div className="flex-shrink-0">
                <svg className="h-5 w-5 text-red-400" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd"/>
                </svg>
              </div>
              <div className="ml-3">
                <p className="text-red-800 font-medium">{error}</p>
              </div>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="bg-white rounded-2xl shadow-xl p-6 mb-8">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center space-y-4 sm:space-y-0">
            <button
              onClick={handleTrackAll}
              disabled={isLoading || users.filter(u => !u.isAdmin).length === 0}
              className="bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 text-white px-8 py-4 rounded-xl font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 flex items-center space-x-3 shadow-lg hover:shadow-xl transform hover:-translate-y-0.5"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/>
              </svg>
              <span>Track All Users ({users.filter(u => !u.isAdmin).length})</span>
            </button>

            <button
              onClick={() => setShowAddUserForm(true)}
              className="bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white px-8 py-4 rounded-xl font-semibold transition-all duration-200 flex items-center space-x-3 shadow-lg hover:shadow-xl transform hover:-translate-y-0.5"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6v6m0 0v6m0-6h6m-6 0H6"/>
              </svg>
              <span>Add New User</span>
            </button>
          </div>
        </div>

        {/* Add User Modal */}
        {showAddUserForm && (
          <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
              <div className="p-8">
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-2xl font-bold text-gray-900">Add New User</h2>
                  <button
                    onClick={() => {
                      setShowAddUserForm(false);
                      setFormErrors({});
                    }}
                    className="text-gray-400 hover:text-gray-600 transition-colors p-2 hover:bg-gray-100 rounded-lg"
                  >
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"/>
                    </svg>
                  </button>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">Username *</label>
                    <input
                      type="text"
                      value={newUser.username}
                      onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                      className={`w-full border ${formErrors.username ? 'border-red-300' : 'border-gray-300'} rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200`}
                      disabled={isLoading}
                      placeholder="Enter username"
                    />
                    {formErrors.username && <p className="text-red-500 text-xs mt-1">{formErrors.username}</p>}
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">Password *</label>
                    <input
                      type="password"
                      value={newUser.password}
                      onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                      className={`w-full border ${formErrors.password ? 'border-red-300' : 'border-gray-300'} rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200`}
                      disabled={isLoading}
                      placeholder="Enter password"
                    />
                    {formErrors.password && <p className="text-red-500 text-xs mt-1">{formErrors.password}</p>}
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">Full Name *</label>
                    <input
                      type="text"
                      value={newUser.name}
                      onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                      className={`w-full border ${formErrors.name ? 'border-red-300' : 'border-gray-300'} rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200`}
                      disabled={isLoading}
                      placeholder="Enter full name"
                    />
                    {formErrors.name && <p className="text-red-500 text-xs mt-1">{formErrors.name}</p>}
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">Email Address *</label>
                    <input
                      type="email"
                      value={newUser.email}
                      onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                      className={`w-full border ${formErrors.email ? 'border-red-300' : 'border-gray-300'} rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200`}
                      disabled={isLoading}
                      placeholder="Enter email address"
                    />
                    {formErrors.email && <p className="text-red-500 text-xs mt-1">{formErrors.email}</p>}
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">Phone Number *</label>
                    <input
                      type="tel"
                      value={newUser.number}
                      onChange={(e) => setNewUser({ ...newUser, number: e.target.value })}
                      className={`w-full border ${formErrors.number ? 'border-red-300' : 'border-gray-300'} rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200`}
                      disabled={isLoading}
                      placeholder="Enter phone number"
                    />
                    {formErrors.number && <p className="text-red-500 text-xs mt-1">{formErrors.number}</p>}
                  </div>

                  <div className="flex items-center">
                    <div className="flex items-center h-full">
                      <input
                        type="checkbox"
                        checked={newUser.isAdmin}
                        onChange={(e) => setNewUser({ ...newUser, isAdmin: e.target.checked })}
                        className="w-5 h-5 text-blue-600 rounded focus:ring-2 focus:ring-blue-500 border-2 border-gray-300"
                        disabled={isLoading}
                      />
                      <label className="ml-3 text-sm font-semibold text-gray-700">Administrator Privileges</label>
                    </div>
                  </div>
                </div>
                
                <div className="flex gap-4 mt-8 pt-6 border-t border-gray-200">
                  <button
                    onClick={handleAddUser}
                    disabled={isLoading}
                    className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 px-6 rounded-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 flex items-center justify-center space-x-2"
                  >
                    {isLoading && (
                      <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"/>
                      </svg>
                    )}
                    <span>{isLoading ? 'Adding User...' : 'Add User'}</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowAddUserForm(false);
                      setFormErrors({});
                    }}
                    disabled={isLoading}
                    className="bg-gray-500 hover:bg-gray-600 text-white py-3 px-6 rounded-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Edit User Form */}
        {editingUser && (
          <div className="bg-white rounded-2xl shadow-xl p-8 mb-8 border-l-4 border-amber-500">
            <h2 className="text-2xl font-bold text-gray-900 mb-6 flex items-center">
              <svg className="w-6 h-6 mr-2 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
              </svg>
              Edit User
            </h2>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Username *</label>
                <input
                  type="text"
                  value={editingUser.username}
                  onChange={(e) => setEditingUser({ ...editingUser, username: e.target.value })}
                  className={`w-full border ${formErrors.username ? 'border-red-300' : 'border-gray-300'} rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200`}
                  disabled={isLoading}
                />
                {formErrors.username && <p className="text-red-500 text-xs mt-1">{formErrors.username}</p>}
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Full Name *</label>
                <input
                  type="text"
                  value={editingUser.name}
                  onChange={(e) => setEditingUser({ ...editingUser, name: e.target.value })}
                  className={`w-full border ${formErrors.name ? 'border-red-300' : 'border-gray-300'} rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200`}
                  disabled={isLoading}
                />
                {formErrors.name && <p className="text-red-500 text-xs mt-1">{formErrors.name}</p>}
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Email Address *</label>
                <input
                  type="email"
                  value={editingUser.email}
                  onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })}
                  className={`w-full border ${formErrors.email ? 'border-red-300' : 'border-gray-300'} rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200`}
                  disabled={isLoading}
                />
                {formErrors.email && <p className="text-red-500 text-xs mt-1">{formErrors.email}</p>}
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Phone Number *</label>
                <input
                  type="tel"
                  value={editingUser.number}
                  onChange={(e) => setEditingUser({ ...editingUser, number: e.target.value })}
                  className={`w-full border ${formErrors.number ? 'border-red-300' : 'border-gray-300'} rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200`}
                  disabled={isLoading}
                />
                {formErrors.number && <p className="text-red-500 text-xs mt-1">{formErrors.number}</p>}
              </div>

              <div className="flex items-center">
                <input
                  type="checkbox"
                  checked={editingUser.isAdmin}
                  onChange={(e) => setEditingUser({ ...editingUser, isAdmin: e.target.checked })}
                  className="w-5 h-5 text-blue-600 rounded focus:ring-2 focus:ring-blue-500 border-2 border-gray-300"
                  disabled={isLoading}
                />
                <label className="ml-3 text-sm font-semibold text-gray-700">Administrator Privileges</label>
              </div>
            </div>
            
            <div className="flex gap-4 pt-6 border-t border-gray-200">
              <button
                onClick={handleUpdateUser}
                disabled={isLoading}
                className="bg-blue-600 hover:bg-blue-700 text-white py-3 px-8 rounded-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 flex items-center space-x-2"
              >
                {isLoading && (
                  <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"/>
                  </svg>
                )}
                <span>{isLoading ? 'Updating...' : 'Update User'}</span>
              </button>
              <button
                onClick={() => {
                  setEditingUser(null);
                  setFormErrors({});
                }}
                disabled={isLoading}
                className="bg-gray-500 hover:bg-gray-600 text-white py-3 px-8 rounded-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        
        {/* Users Table */}
        <div className="bg-white rounded-2xl shadow-xl overflow-hidden">
          <div className="p-6 border-b border-gray-200">
            <h3 className="text-xl font-bold text-gray-900">All Users</h3>
            <p className="text-gray-600 mt-1">Manage and monitor user accounts</p>
          </div>
          
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="text-left py-4 px-6 font-semibold text-gray-700">User</th>
                  <th className="text-left py-4 px-6 font-semibold text-gray-700">Contact</th>
                  <th className="text-left py-4 px-6 font-semibold text-gray-700">Status</th>
                  <th className="text-left py-4 px-6 font-semibold text-gray-700">Role</th>
                  <th className="text-left py-4 px-6 font-semibold text-gray-700">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {users.length === 0 && !isLoading ? (
                  <tr>
                    <td colSpan="5" className="py-16 text-center">
                      <div className="flex flex-col items-center">
                        <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
                          <svg className="w-8 h-8 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197m13.5-9a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z"/>
                          </svg>
                        </div>
                        <h3 className="text-lg font-medium text-gray-900 mb-2">No users found</h3>
                        <p className="text-gray-500">Get started by adding your first user</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  users.map((user) => (
                    <tr key={user._id} className="hover:bg-gray-50 transition-colors duration-150">
                      <td className="py-6 px-6">
                        <div className="flex items-center">
                          <div className="w-10 h-10 bg-gradient-to-r from-blue-500 to-purple-600 rounded-full flex items-center justify-center text-white font-semibold text-sm mr-4">
{user.name && user.name.length > 0 ? user.name.charAt(0).toUpperCase() : '?'}
                          </div>
                          <div>
                            <p className="font-semibold text-gray-900">{user.name}</p>
                            <p className="text-gray-500 text-sm">@{user.username}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-6 px-6">
                        <div>
                          <p className="text-gray-900">{user.email || 'No email'}</p>
                          <p className="text-gray-500 text-sm">{user.number || 'No phone'}</p>
                        </div>
                      </td>
                      <td className="py-6 px-6">
                        <span className={getStatusBadge(user.status)}>
                          <span className={`w-2 h-2 rounded-full mr-2 ${
                            user.status?.toLowerCase() === 'foreground' ? 'bg-emerald-600' :
                            user.status?.toLowerCase() === 'background' ? 'bg-amber-600' : 'bg-slate-600'
                          }`}></span>
                          {formatStatus(user.status)}
                        </span>
                      </td>
                      <td className="py-6 px-6">
                        {user.isAdmin ? (
                          <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-purple-100 text-purple-800 ring-1 ring-purple-600/20">
                            <svg className="w-3 h-3 mr-1" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M2.166 4.999A11.954 11.954 0 0010 1.944 11.954 11.954 0 0017.834 5c.11.65.166 1.32.166 2.001 0 5.225-3.34 9.67-8 11.317C5.34 16.67 2 12.225 2 7c0-.682.057-1.35.166-2.001zm11.541 3.708a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd"/>
                            </svg>
                            Admin
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-gray-100 text-gray-700 ring-1 ring-gray-600/20">
                            <svg className="w-3 h-3 mr-1" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" clipRule="evenodd"/>
                            </svg>
                            User
                          </span>
                        )}
                      </td>
                      <td className="py-6 px-6">
                        <div className="flex space-x-2">
                          <button
                            onClick={() => onSelectUser(user)}
                            disabled={isLoading}
                            className="bg-emerald-500 hover:bg-emerald-600 text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 flex items-center space-x-1"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/>
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/>
                            </svg>
                            <span>Track</span>
                          </button>
                          <button
                            onClick={() => setEditingUser(user)}
                            disabled={isLoading}
                            className="bg-amber-500 hover:bg-amber-600 text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 flex items-center space-x-1"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
                            </svg>
                            <span>Edit</span>
                          </button>
                          <button
                            onClick={() => handleDeleteUser(user._id)}
                            disabled={isLoading}
                            className="bg-red-500 hover:bg-red-600 text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 flex items-center space-x-1"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
                            </svg>
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {isLoading && (
            <div className="flex justify-center items-center py-12">
              <div className="flex items-center px-6 py-4 font-semibold text-sm shadow-sm rounded-xl text-blue-700 bg-blue-50 border border-blue-200">
                <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-blue-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                Loading users...
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default UserList;
