import React, { useState, useEffect } from 'react';
import UserList from './components/UserList';
import MapView from './components/MapView';

const App = () => {
  const [token, setToken] = useState(localStorage.getItem('token') || null);
  const [selectedUser, setSelectedUser] = useState(null);
  const [selectedUsers, setSelectedUsers] = useState([]);
  const [isTrackingAll, setIsTrackingAll] = useState(false);
  const [credentials, setCredentials] = useState({ username: '', password: '' });
  const [error, setError] = useState('');

  useEffect(() => {
    if (token) {
      localStorage.setItem('token', token);
    }
  }, [token]);

  const handleLogin = async () => {
    try {
      const response = await fetch('https://trainer-backend-soj9.onrender.com/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials),
      });
      if (response.ok) {
        const data = await response.json();
        if (data.token && data.isAdmin) {
          setToken(data.token);
          setCredentials({ username: '', password: '' });
          setError('');
        } else {
          setError('Admin access required');
        }
      } else {
        const errorData = await response.json().catch(() => ({}));
        setError(errorData.message || `Login failed: ${response.status}`);
      }
    } catch (e) {
      setError(`Login error: ${e.message}`);
    }
  };

  const handleLogout = () => {
    setToken(null);
    setSelectedUser(null);
    setSelectedUsers([]);
    setIsTrackingAll(false);
    localStorage.removeItem('token');
  };

  // Handle single user selection
  const handleSelectUser = (user) => {
    console.log('Single user selected:', user);
    setSelectedUser(user);
    setSelectedUsers([]);
    setIsTrackingAll(false);
  };

  // Handle track all users
  const handleTrackAll = (userIds, users) => {
    console.log('Track all users called with:', { userIds, users });
    setSelectedUsers(users);
    setSelectedUser(null);
    setIsTrackingAll(true);
  };

  // Handle back to user list
  const handleBackToUserList = () => {
    setSelectedUser(null);
    setSelectedUsers([]);
    setIsTrackingAll(false);
  };

  // Check if we're in map view (either single user or tracking all)
  const isInMapView = selectedUser || isTrackingAll;

  return (
    <div className="container mx-auto p-4">
      {!token ? (
        <div className="max-w-md mx-auto bg-white p-6 rounded-lg shadow-md">
          <h1 className="text-2xl font-bold mb-4 text-center">Admin Login</h1>
          {error && <p className="text-red-500 mb-4 text-center">{error}</p>}
          <div className="flex flex-col space-y-4">
            <input
              type="text"
              placeholder="Username"
              value={credentials.username}
              onChange={(e) => setCredentials({ ...credentials, username: e.target.value })}
              className="border p-2 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <input
              type="password"
              placeholder="Password"
              value={credentials.password}
              onChange={(e) => setCredentials({ ...credentials, password: e.target.value })}
              className="border p-2 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              onClick={handleLogin}
              className="bg-blue-500 text-white p-2 rounded hover:bg-blue-600"
            >
              Login
            </button>
          </div>
        </div>
      ) : (
        <div>
          <div className="flex justify-between items-center mb-4">
            <h1 className="text-2xl font-bold">User Dashboard</h1>
            <button
              onClick={handleLogout}
              className="bg-red-500 text-white p-2 rounded hover:bg-red-600"
            >
              Logout
            </button>
          </div>
          
          {isInMapView ? (
            <div>
              <button
                onClick={handleBackToUserList}
                className="bg-gray-600 text-white px-4 py-2 mb-4 rounded-lg hover:bg-gray-700 transition-colors duration-200 flex items-center space-x-2"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"/>
                </svg>
                <span>Back to User List</span>
              </button>
              
              <MapView
                user={isTrackingAll ? null : selectedUser}
                users={isTrackingAll ? selectedUsers : null}
                token={token}
                isTrackingAll={isTrackingAll}
              />
            </div>
          ) : (
            <UserList
              token={token}
              onSelectUser={handleSelectUser}
              onTrackAll={handleTrackAll}
            />
          )}
        </div>
      )}
    </div>
  );
};

export default App;