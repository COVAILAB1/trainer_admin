import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import ApiService from '../services/ApiService';
// Custom debounce hook
const ZOOM_LEVELS = {
  WORLD: 3,
  COUNTRY: 6, 
  REGION: 9,
  CITY: 12,
  STREET: 15,
  BUILDING: 18
};



const FEATURE_VISIBILITY = {
  SHOW_LABELS: 5,        // Show names at zoom 10+
  SHOW_DESTINATIONS: 7,   // Show red dots at zoom 8+
  SHOW_ROUTES: 7,        // Show routes at zoom 12+
  SHOW_DETAILED_INFO: 14  // Show detailed popups at zoom 14+
};
const BATCH_SIZE = 50; // Process users in batches
const MAX_VISIBLE_USERS = 200; // Allow up to 200 users
const UPDATE_INTERVALS = {
  SINGLE_USER: 3000,        // 3 seconds - you can change this
  MULTI_USER_SMALL: 5000,   // 5 seconds for < 50 users
  MULTI_USER_LARGE: 8000,   // 8 seconds for 50-99 users (reduced from 10s)
  MULTI_USER_HUGE: 12000    // 12 seconds for 100+ users (reduced from 15s)
};

// Helper function to get max users for zoom level


// Helper function to check feature visibility
const shouldShowFeature = (zoom, feature) => {
  return zoom >= FEATURE_VISIBILITY[feature];
};
const calculateDistance = (lat1, lng1, lat2, lng2) => {
  const R = 6371; // Earth's radius in kilometers
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLng/2) * Math.sin(dLng/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  const distance = R * c * 1000; // Convert to meters
  return distance;
};

const isToday = (dateString) => {
  if (!dateString) return false;
  const today = new Date();
  const checkDate = new Date(dateString);
  return today.toDateString() === checkDate.toDateString();
};

const useDebounce = (value, delay) => {
  const [debouncedValue, setDebouncedValue] = useState(value);
  
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value);
    }, delay);
    
    return () => {
      clearTimeout(handler);
    };
  }, [value, delay]);
  
  return debouncedValue;
};

//fetch all userdata
const useMapData = (userId, users, token, isTrackingAll, isTrackingArmed) => {
  const [userLocation, setUserLocation] = useState(null);
  const [destination, setDestination] = useState(null);
  const [route, setRoute] = useState(null);
  const [allUsersData, setAllUsersData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastFetchTime, setLastFetchTime] = useState(0);
  const [dataCache, setDataCache] = useState(new Map());

  // Batch processing with Promise pooling
  const processBatch = async (userBatch, token, batchIndex) => {
    const batchPromises = userBatch.map(async (user) => {
      const cacheKey = `${user._id}_${Math.floor(Date.now() / 30000)}`; // 30s cache
      
      if (dataCache.has(cacheKey)) {
        return dataCache.get(cacheKey);
      }

      try {
        const [destResponse, tracking] = await Promise.all([
          ApiService.getUserDestination(user._id, token).catch(() => null),
          ApiService.getUserTrackingData(user._id, token).catch(() => null),
        ]);
        
        let routeData = null;
        if (destResponse && tracking && batchIndex < 2) { // Only get routes for first 100 users
          try {
            routeData = await ApiService.getRouteWithFallback(
              { lat: tracking.latitude, lng: tracking.longitude },
              { lat: destResponse.latitude, lng: destResponse.longitude },
              token
            );
          } catch (e) {
            routeData = null;
          }
        }
        
        const result = {
          user,
          destination: destResponse,
          location: tracking,
          route: routeData,
          lastUpdated: Date.now()
        };

        // Cache the result
        setDataCache(prev => new Map(prev.set(cacheKey, result)));
        return result;
      } catch (e) {
        return {
          user,
          destination: null,
          location: null,
          route: null,
          error: e.message
        };
      }
    });
    
    return Promise.all(batchPromises);
  };

  const fetchAllUsersData = useCallback(async () => {
    if (!isTrackingAll || !users?.length || !isTrackingArmed) return;
    
    const now = Date.now();
    const timeSinceLastFetch = now - lastFetchTime;
    const minInterval = users.length >= 100 ? UPDATE_INTERVALS.MULTI_USER_HUGE :
                      users.length >= 50 ? UPDATE_INTERVALS.MULTI_USER_LARGE :
                      UPDATE_INTERVALS.MULTI_USER_SMALL;
    
    if (timeSinceLastFetch < minInterval) return;
    
    try {
      setLoading(true);
      setError('');
      
      // Limit users and process in batches
      const limitedUsers = users.slice(0, MAX_VISIBLE_USERS);
      const batches = [];
      for (let i = 0; i < limitedUsers.length; i += BATCH_SIZE) {
        batches.push(limitedUsers.slice(i, i + BATCH_SIZE));
      }
      
      // Process batches with controlled concurrency
      const allResults = [];
      for (let i = 0; i < batches.length; i++) {
        const batchResults = await processBatch(batches[i], token, i);
        allResults.push(...batchResults);
        
        // Small delay between batches to prevent overwhelming the server
        if (i < batches.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }
      
      setAllUsersData(allResults);
      setLastFetchTime(now);
    } catch (e) {
      setError(e.message || 'Failed to fetch users data');
    } finally {
      setLoading(false);
    }
  }, [isTrackingAll, users, isTrackingArmed, lastFetchTime, processBatch, token]);

  // Original fetchSingleUserData remains the same
  const fetchSingleUserData = useCallback(async () => {
    if (!userId || isTrackingAll || !isTrackingArmed) return;
    
    try {
      setLoading(true);
      setError('');
      
      const [destResponse, tracking] = await Promise.all([
        ApiService.getUserDestination(userId, token).catch(() => null),
        ApiService.getUserTrackingData(userId, token).catch(() => null),
      ]);
      
      setDestination(destResponse);
      setUserLocation(tracking);
      
      if (destResponse && tracking) {
        try {
          const routeData = await ApiService.getRouteWithFallback(
            { lat: tracking.latitude, lng: tracking.longitude },
            { lat: destResponse.latitude, lng: destResponse.longitude },
            token
          );
          setRoute(routeData);
        } catch (e) {
          setRoute(null);
        }
      } else {
        setRoute(null);
      }
    } catch (e) {
      setError(e.message || 'Failed to fetch user data');
    } finally {
      setLoading(false);
    }
  }, [userId, token, isTrackingAll, isTrackingArmed]);

  return {
    userLocation,
    destination,
    route,
    allUsersData,
    loading,
    error,
    setError,
    setDestination,
    setRoute,
    fetchSingleUserData,
    fetchAllUsersData,
    userCount: users?.length || 0,
    visibleUserCount: Math.min(users?.length || 0, MAX_VISIBLE_USERS)
  };
};


// Memoized components
const UserStatCard = React.memo(({ title, value, icon, color, subtitle }) => (
  <div className={`bg-gradient-to-r from-${color}-500 to-${color}-600 text-white p-4 rounded-xl shadow-lg transform hover:scale-105 transition-all duration-200`}>
    <div className="flex items-center justify-between">
      <div>
        <p className={`text-${color}-100 text-sm font-medium mb-1`}>{title}</p>
        <p className="text-2xl font-bold mb-1">{value}</p>
        {subtitle && <p className={`text-${color}-200 text-xs`}>{subtitle}</p>}
      </div>
      <div className={`bg-${color}-400 bg-opacity-30 p-2 rounded-lg`}>
        {icon}
      </div>
    </div>
  </div>
));

const StatusIndicator = React.memo(({ status, label }) => {
  const getStatusColor = (status) => {
    switch (status?.toLowerCase()) {
      case 'foreground': return 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-600/20';
      case 'background': return 'bg-amber-100 text-amber-800 ring-1 ring-amber-600/20';
      default: return 'bg-slate-100 text-slate-700 ring-1 ring-slate-600/20';
    }
  };

  const getStatusIcon = (status) => {
    switch (status?.toLowerCase()) {
      case 'foreground':
        return <span className="w-2 h-2 bg-emerald-500 rounded-full mr-2"></span>;
      case 'background':
        return <span className="w-2 h-2 bg-amber-500 rounded-full mr-2"></span>;
      default:
        return <span className="w-2 h-2 bg-slate-500 rounded-full mr-2"></span>;
    }
  };

  return (
    <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold transition-all duration-200 ${getStatusColor(status)}`}>
      {getStatusIcon(status)}
      {label || (status?.toLowerCase() === 'foreground' ? 'Active' : status?.toLowerCase() === 'background' ? 'Background' : 'Offline')}
    </span>
  );
});

const LoadingSkeleton = React.memo(() => (
  <div className="animate-pulse">
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
      {[...Array(4)].map((_, i) => (
        <div key={i} className="bg-gray-200 h-24 rounded-xl"></div>
      ))}
    </div>
    <div className="bg-gray-200 h-96 rounded-xl mb-4"></div>
    <div className="bg-gray-200 h-64 rounded-xl"></div>
  </div>
));

const ToastNotification = React.memo(({ message, type, onClose }) => {
  useEffect(() => {
    if (message) {
      const timer = setTimeout(onClose, 4000);
      return () => clearTimeout(timer);
    }
  }, [message, onClose]);

  if (!message) return null;

  const getToastStyles = () => {
    switch (type) {
      case 'success':
        return 'bg-emerald-500 text-white';
      case 'error':
        return 'bg-red-500 text-white';
      case 'warning':
        return 'bg-amber-500 text-white';
      default:
        return 'bg-blue-500 text-white';
    }
  };

  const getToastIcon = () => {
    switch (type) {
      case 'success':
        return (
          <svg className="w-5 h-5 mr-2" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
          </svg>
        );
      case 'error':
        return (
          <svg className="w-5 h-5 mr-2" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
          </svg>
        );
      case 'warning':
        return (
          <svg className="w-5 h-5 mr-2" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
          </svg>
        );
      default:
        return null;
    }
  };

  return (
    <div className={`fixed top-4 right-4 z-50 px-6 py-4 rounded-lg shadow-lg transform transition-all duration-300 ${getToastStyles()}`}>
      <div className="flex items-center">
        {getToastIcon()}
        <span className="font-medium">{message}</span>
        <button onClick={onClose} className="ml-3 text-white/80 hover:text-white">
          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
          </svg>
        </button>
      </div>
    </div>
  );
});

const MapView = ({ user, users, token, isTrackingAll = false }) => {
  const [map, setMap] = useState(null);
  const [isTrackingArmed, setIsTrackingArmed] = useState(true);
  const [newDestination, setNewDestination] = useState({ lat: '', lng: '' });
  const [isSelectOnMapMode, setIsSelectOnMapMode] = useState(false);
  const [hasInitiallyZoomedToUser, setHasInitiallyZoomedToUser] = useState(false);
  const [toast, setToast] = useState({ message: '', type: '', show: false });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mapStyle, setMapStyle] = useState('roadmap');
  const [searchFilter, setSearchFilter] = useState('');

  // Refs
  const mapRef = useRef(null);
  const autocompleteRef = useRef(null);
  const userMarkerRef = useRef(null);
  const destMarkerRef = useRef(null);
  const polylineRef = useRef(null);
  const mapClickListenerRef = useRef(null);
  const tempMarkerRef = useRef(null);
  const updateIntervalRef = useRef(null);
  
  // Multi-user refs
  const allUserMarkersRef = useRef(new Map());
  const allDestMarkersRef = useRef(new Map());
  const allPolylinesRef = useRef(new Map());
  const allInfoWindowsRef = useRef(new Map());

  // Custom hook for data management
  const {
    userLocation,
    destination,
    route,
    allUsersData,
    loading,
    error,
    setError,
    setDestination,
    setRoute,
    fetchSingleUserData,
    fetchAllUsersData
  } = useMapData(user?._id, users, token, isTrackingAll, isTrackingArmed);

  // Debounced search filter
  const debouncedSearchFilter = useDebounce(searchFilter, 300);

 
  // Toast notification helper
  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type, show: true });
  }, []);

  const hideToast = useCallback(() => {
    setToast({ message: '', type: '', show: false });
  }, []);

  // Initialize map and autocomplete
  useEffect(() => {
    if (!mapRef.current || map) return;

    const mapInstance = new window.google.maps.Map(mapRef.current, {
      center: { lat: 20.5937, lng: 78.9629 }, // India center
      zoom: 5,
      mapTypeControl: true,
      streetViewControl: false,
      fullscreenControl: true,
      zoomControl: true,
      mapTypeId: mapStyle,
    });
    
    setMap(mapInstance);

    // Initialize autocomplete
    const input = document.getElementById('autocomplete');
    if (input) {
      const autocomplete = new window.google.maps.places.Autocomplete(input, {
        fields: ['place_id', 'geometry', 'name', 'formatted_address'],
        types: ['establishment', 'geocode'],
      });
      autocompleteRef.current = autocomplete;

      autocomplete.addListener('place_changed', () => {
        const place = autocomplete.getPlace();
        if (place.geometry) {
          const lat = place.geometry.location.lat();
          const lng = place.geometry.location.lng();
          setNewDestination({ lat: lat.toString(), lng: lng.toString() });
          
          mapInstance.setCenter({ lat, lng });
          mapInstance.setZoom(15);
          
          if (tempMarkerRef.current) {
            tempMarkerRef.current.setMap(null);
          }
          
          tempMarkerRef.current = new window.google.maps.Marker({
            position: { lat, lng },
            map: mapInstance,
            title: place.name || place.formatted_address,
            icon: { url: 'http://maps.google.com/mapfiles/ms/icons/green-dot.png' },
            animation: window.google.maps.Animation.DROP,
          });
        } else {
          showToast('Place not found', 'error');
        }
      });
    }

    return () => {
      if (tempMarkerRef.current) {
        tempMarkerRef.current.setMap(null);
      }
    };
  }, [map, mapStyle, showToast]);

  // Handle map click for destination selection
  useEffect(() => {
    if (!map) return;

    if (isSelectOnMapMode && !isTrackingAll) {
      mapClickListenerRef.current = map.addListener('click', (event) => {
        const lat = event.latLng.lat();
        const lng = event.latLng.lng();
        const currentDate = newDestination.date;
        setNewDestination({ lat: lat.toString(), lng: lng.toString(), date: currentDate });
        
        if (tempMarkerRef.current) {
          tempMarkerRef.current.setMap(null);
        }
        
        tempMarkerRef.current = new window.google.maps.Marker({
          position: { lat, lng },
          map,
          title: 'Selected Location',
          icon: { url: 'http://maps.google.com/mapfiles/ms/icons/green-dot.png' },
          animation: window.google.maps.Animation.DROP,
        });
        
        setIsSelectOnMapMode(false);
        showToast('Location selected. Click "Assign Destination" to confirm.', 'success');
      });
      
      map.setOptions({ draggableCursor: 'crosshair' });
    } else {
      if (mapClickListenerRef.current) {
        window.google.maps.event.removeListener(mapClickListenerRef.current);
        mapClickListenerRef.current = null;
      }
      map.setOptions({ draggableCursor: null });
    }

    return () => {
      if (mapClickListenerRef.current) {
        window.google.maps.event.removeListener(mapClickListenerRef.current);
        mapClickListenerRef.current = null;
      }
    };
  }, [map, isSelectOnMapMode, isTrackingAll, showToast, newDestination.date]);

  // Data fetching effect with optimized intervals
useEffect(() => {
  if (!isTrackingArmed || !map) return;

  const fetchData = isTrackingAll ? fetchAllUsersData : fetchSingleUserData;
  
  // Initial fetch
  fetchData();
  
  // Dynamic interval based on user count
  const getUpdateInterval = () => {
    if (!isTrackingAll) return UPDATE_INTERVALS.SINGLE_USER;
    
    const userCount = users?.length || 0;
    if (userCount >= 100) return UPDATE_INTERVALS.MULTI_USER_HUGE;
    if (userCount >= 50) return UPDATE_INTERVALS.MULTI_USER_LARGE;
    return UPDATE_INTERVALS.MULTI_USER_SMALL;
  };
  
  const interval = getUpdateInterval();
  updateIntervalRef.current = setInterval(fetchData, interval);
  
  return () => {
    if (updateIntervalRef.current) {
      clearInterval(updateIntervalRef.current);
    }
  };
}, [isTrackingArmed, map, isTrackingAll, fetchAllUsersData, fetchSingleUserData, users]);

  // Single user map updates
 useEffect(() => {
    if (!map || isTrackingAll || !isTrackingArmed) return;

    // Handle user location marker with custom SVG and label
    if (userLocation) {
      const position = { lat: userLocation.latitude, lng: userLocation.longitude };
      
      if (!userMarkerRef.current) {
        // Create custom marker with SVG icon
        userMarkerRef.current = new window.google.maps.Marker({
          position,
          map,
          title: `${user?.name || 'User'} - Current Location`,
          icon: { 
            url: 'https://cdn-icons-png.flaticon.com/128/3439/3439472.png',
            scaledSize: new window.google.maps.Size(40, 32),
            anchor: new window.google.maps.Point(20, 40),
            labelOrigin: new window.google.maps.Point(20, -15), // Position label above icon

          },
          zIndex: 1000,
          label: {
            text: user?.name || 'User',
            color: '#1f2937',
            fontSize: '12px',
            fontWeight: 'bold',
            className: 'user-marker-label'
          }
        });
        
      } else {
        userMarkerRef.current.setPosition(position);
      }
      
      if (!hasInitiallyZoomedToUser) {
        map.setCenter(position);
        map.setZoom(15);
        setHasInitiallyZoomedToUser(true);
      }
    } else if (!userLocation && userMarkerRef.current) {
      userMarkerRef.current.setMap(null);
      userMarkerRef.current = null;
    }

    // Handle destination marker
    if (destination) {
      const position = { lat: destination.latitude, lng: destination.longitude };
      
      if (!destMarkerRef.current) {
        destMarkerRef.current = new window.google.maps.Marker({
          position,
          map,
          title: 'Destination',
          icon: { 
            url: 'http://maps.google.com/mapfiles/ms/icons/red-dot.png',
            scaledSize: new window.google.maps.Size(32, 32),
          },
          zIndex: 999,
        });

         // Add click listener to show destination info
        destMarkerRef.current.addListener('click', () => {
          const infoWindow = new window.google.maps.InfoWindow({
           content: `
              <div style="padding: 8px; font-family: 'Inter', sans-serif;">
                <div style="font-weight: 600; color: #1f2937; margin-bottom: 4px;">Destination</div>
                <div style="font-size: 12px; color: #6b7280;">
                
                  📍 ${destination.latitude.toFixed(6)}, ${destination.longitude.toFixed(6)}
                </div>
                ${destination.name ? `<div style="font-size: 12px; color: #059669; margin-top: 4px;">${destination.name}</div>` : ''}
              </div>
            `
          });
          infoWindow.open(map, destMarkerRef.current);
        });
        
      } else {
        destMarkerRef.current.setPosition(position);
      }
    } else if (!destination && destMarkerRef.current) {
      destMarkerRef.current.setMap(null);
      destMarkerRef.current = null;
    }

    // Handle route polyline - THIS WAS MISSING IN YOUR CODE
    if (route && route.points && Array.isArray(route.points)) {
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
      }
      
      polylineRef.current = new window.google.maps.Polyline({
        path: route.points,
        strokeColor: route.isStraightLine ? '#FFA500' : '#FF0000',
        strokeOpacity: 0.8,
        strokeWeight: route.isStraightLine ? 3 : 4,
        map,
        zIndex: 100,
      });
    } else if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }

  }, [userLocation, destination, route, map, isTrackingAll, isTrackingArmed, user, hasInitiallyZoomedToUser]);

  // 4. REPLACE: Multi-user map updates with better icon handling
useEffect(() => {
  if (!isTrackingAll || !map || !isTrackingArmed) {
    // Clear all markers when not in multi-user mode
    allUserMarkersRef.current.forEach(marker => marker.setMap(null));
    allDestMarkersRef.current.forEach(marker => marker.setMap(null));
    allPolylinesRef.current.forEach(polyline => polyline.setMap(null));
    allInfoWindowsRef.current.forEach(infoWindow => infoWindow.close());
    
    allUserMarkersRef.current.clear();
    allDestMarkersRef.current.clear();
    allPolylinesRef.current.clear();
    allInfoWindowsRef.current.clear();
    return;
  }

  // Get map bounds for viewport culling
  const bounds = map.getBounds();
  const zoom = map.getZoom();
  
  // Filter users based on search and viewport
  let filteredUsersData = debouncedSearchFilter
    ? allUsersData.filter(userData => 
        userData.user.name.toLowerCase().includes(debouncedSearchFilter.toLowerCase())
      )
    : allUsersData;

  // Viewport culling - only show users in current view + buffer
  if (bounds && zoom > 8) { // Only cull at reasonable zoom levels
    filteredUsersData = filteredUsersData.filter(userData => {
      if (!userData.location) return false;
      const position = new window.google.maps.LatLng(
        userData.location.latitude, 
        userData.location.longitude
      );
      return bounds.contains(position);
    });
  }

  // Limit visible markers based on zoom level and performance
  const maxMarkersForZoom = zoom > 12 ? MAX_VISIBLE_USERS : 
                           zoom > 10 ? 75 : 
                           zoom > 8 ? 50 : 30; // Slightly increased minimum
  
  filteredUsersData = filteredUsersData.slice(0, maxMarkersForZoom);

  // Clear existing markers efficiently
  const markersToRemove = [];
  allUserMarkersRef.current.forEach((marker, userId) => {
    if (!filteredUsersData.some(userData => userData.user._id === userId)) {
      markersToRemove.push(userId);
    }
  });
  
  markersToRemove.forEach(userId => {
    const marker = allUserMarkersRef.current.get(userId);
    const destMarker = allDestMarkersRef.current.get(userId);
    const polyline = allPolylinesRef.current.get(userId);
    const infoWindow = allInfoWindowsRef.current.get(userId);
    
    if (marker) marker.setMap(null);
    if (destMarker) destMarker.setMap(null);
    if (polyline) polyline.setMap(null);
    if (infoWindow) infoWindow.close();
    
    allUserMarkersRef.current.delete(userId);
    allDestMarkersRef.current.delete(userId);
    allPolylinesRef.current.delete(userId);
    allInfoWindowsRef.current.delete(userId);
  });

  const mapBounds = new window.google.maps.LatLngBounds();
  let hasValidLocation = false;

  // Process visible users with requestAnimationFrame for smoother rendering
  const processUsers = async () => {
    for (let i = 0; i < filteredUsersData.length; i += 10) {
      const batch = filteredUsersData.slice(i, i + 10);
      
      await new Promise(resolve => {
        requestAnimationFrame(() => {
          batch.forEach((userData, batchIndex) => {
            const { user, destination, location, route } = userData;
            const globalIndex = i + batchIndex;

            // Create/update user location marker
            if (location) {
              const userPosition = { lat: location.latitude, lng: location.longitude };
              
              let userMarker = allUserMarkersRef.current.get(user._id);
              
              if (!userMarker) {
                // Create info content based on zoom level
                const infoContent = shouldShowFeature(zoom, 'SHOW_DETAILED_INFO') ? `
                  <div style="padding: 12px; min-width: 220px; font-family: system-ui;">
                    <div style="font-weight: 600; color: #1f2937; margin-bottom: 6px; font-size: 16px;">${user.name}</div>
                    <div style="font-size: 13px; color: #6b7280; margin-bottom: 3px;">
                      📍 ${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}
                    </div>
                    <div style="font-size: 13px; color: #6b7280; margin-bottom: 6px;">
                      🚗 Speed: ${location.speed?.toFixed(2) || 0} km/h
                    </div>
                    ${route ? `
                      <div style="font-size: 13px; color: #059669; margin-top: 8px; padding-top: 6px; border-top: 1px solid #e5e7eb;">
                        📏 Distance: ${route.distanceText || (route.distance ? route.distance.toFixed(2) + ' km' : 'N/A')}<br/>
                        ⏱️ ETA: ${route.duration || 'N/A'}
                        ${route.isStraightLine ? '<br/><span style="color: #5b1100ff; font-size: 11px;">⚠️ Straight-line estimate</span>' : ''}
                      </div>
                    ` : destination ? `
                      <div style="font-size: 13px; color: #dc2626; margin-top: 8px; padding-top: 6px; border-top: 1px solid #e5e7eb;">
                        🎯 Destination set (no route data)
                      </div>
                    ` : ''}
                  </div>
                ` : `
                  <div style="padding: 8px; font-family: system-ui;">
                    <div style="font-weight: 600; margin-bottom: 4px;">${user.name}</div>
                    <div style="font-size: 12px; color: #666;">
                      Speed: ${location.speed?.toFixed(1) || 0} km/h
                    </div>
                  </div>
                `;

                // Dynamic icon size based on zoom
                const iconSize = zoom >= ZOOM_LEVELS.CITY ? 32 : 
                               zoom >= ZOOM_LEVELS.REGION ? 28 : 24;

                userMarker = new window.google.maps.Marker({
                  position: userPosition,
                  map,
                  title: user.name,
                  icon: { 
                    url: 'https://cdn-icons-png.flaticon.com/128/3439/3439472.png',
                    scaledSize: new window.google.maps.Size(iconSize, Math.round(iconSize * 0.875)),
                    anchor: new window.google.maps.Point(iconSize/2, Math.round(iconSize * 0.875)),
                    labelOrigin: new window.google.maps.Point(iconSize/2, -8),
                  },
                  label: shouldShowFeature(zoom, 'SHOW_LABELS') ? {
                    text: user.name.length > 10 ? user.name.substring(0, 10) + '...' : user.name,
                    color: '#1f2937',
                    fontSize: zoom >= ZOOM_LEVELS.CITY ? '12px' : '10px',
                    fontWeight: 'bold',
                    className: 'user-marker-label'
                  } : null,
                  zIndex: 1000 + globalIndex,
                  optimized: !shouldShowFeature(zoom, 'SHOW_LABELS'), // Optimize when no labels
                });

                // Throttled click handler
                let clickTimeout;
                userMarker.addListener('click', () => {
                  if (clickTimeout) return;
                  clickTimeout = setTimeout(() => clickTimeout = null, 200);
                  
                  allInfoWindowsRef.current.forEach(iw => iw.close());
                  const infoWindow = new window.google.maps.InfoWindow({ content: infoContent });
                  infoWindow.open(map, userMarker);
                  allInfoWindowsRef.current.set(user._id, infoWindow);
                });

                allUserMarkersRef.current.set(user._id, userMarker);
              } else {
                // Just update position for existing marker
                userMarker.setPosition(userPosition);
              }

              mapBounds.extend(userPosition);
              hasValidLocation = true;
            }

            // Show destinations based on zoom level
            if (shouldShowFeature(zoom, 'SHOW_DESTINATIONS') && destination) {
              const destPosition = { lat: destination.latitude, lng: destination.longitude };
              
              let destMarker = allDestMarkersRef.current.get(user._id);
              if (!destMarker) {
                const destIconSize = zoom >= ZOOM_LEVELS.CITY ? 28 : 24;
                
                destMarker = new window.google.maps.Marker({
                  position: destPosition,
                  map,
                  title: `${user.name} - Destination`,
                  icon: { 
                    url: 'http://maps.google.com/mapfiles/ms/icons/red-dot.png',
                    scaledSize: new window.google.maps.Size(destIconSize, destIconSize),
                  },
                  zIndex: 900 + globalIndex,
                  optimized: true,
                });

                // Add click listener for destination info
                destMarker.addListener('click', () => {
                  const destInfoWindow = new window.google.maps.InfoWindow({
                    content: `
                      <div style="padding: 8px; font-family: 'Inter', sans-serif;">
                        <div style="font-weight: 600; color: #1f2937; margin-bottom: 4px;">${user.name}'s Destination</div>
                        <div style="font-size: 12px; color: #6b7280;">
                          📍 ${destination.latitude.toFixed(6)}, ${destination.longitude.toFixed(6)}
                        </div>
                        ${destination.name ? `<div style="font-size: 12px; color: #059669; margin-top: 4px;">${destination.name}</div>` : ''}
                      </div>
                    `
                  });
                  allInfoWindowsRef.current.forEach(iw => iw.close());
                  destInfoWindow.open(map, destMarker);
                });

                allDestMarkersRef.current.set(user._id, destMarker);
              } else {
                destMarker.setPosition(destPosition);
              }

              mapBounds.extend(destPosition);
            }

            // Show routes only when zoomed in enough
            if (shouldShowFeature(zoom, 'SHOW_ROUTES') && route?.points?.length) {
              let polyline = allPolylinesRef.current.get(user._id);
              if (!polyline) {
                polyline = new window.google.maps.Polyline({
                  path: route.points,
                  strokeColor: route.isStraightLine ? '#7e0101ff' : '#FF0000',
                  strokeOpacity: 0.6,
                  strokeWeight: zoom >= ZOOM_LEVELS.STREET ? 4 : 3,
                  map,
                  zIndex: 100 + globalIndex,
                });
                allPolylinesRef.current.set(user._id, polyline);
              }
            }
          });
          resolve();
        });
      });
    }
  };

  processUsers();

  // Fit bounds only initially and when significantly changed
  if (hasValidLocation && !hasInitiallyZoomedToUser) {
    map.fitBounds(mapBounds, { padding: 60 });
    setHasInitiallyZoomedToUser(true);
  }

}, [allUsersData, map, isTrackingAll, isTrackingArmed, hasInitiallyZoomedToUser, debouncedSearchFilter]);

// 5. ADD: CSS for better label styling (add this after the component or in your CSS file)
const labelStyles = `
  .user-marker-label {
    background: rgba(255, 255, 255, 0.95) !important;
    padding: 2px 6px !important;
    border-radius: 4px !important;
    border: 1px solid #d1d5db !important;
    box-shadow: 0 1px 3px rgba(0,0,0,0.1) !important;
    font-family: 'Inter', sans-serif !important;
    white-space: nowrap !important;
  }
`;
useEffect(() => {
  const style = document.createElement('style');
  style.textContent = labelStyles;
  document.head.appendChild(style);
  
  return () => {
    document.head.removeChild(style);
  };
}, [labelStyles]);
  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (updateIntervalRef.current) {
        clearInterval(updateIntervalRef.current);
      }
    };
  }, []);

  // Memoized statistics
const statistics = useMemo(() => {
  if (isTrackingAll) {
    const totalUsers = allUsersData.length;
    const totalAvailable = users?.length || 0;
    const activeUsers = allUsersData.filter(userData => userData.location).length;
    const usersWithDestinations = allUsersData.filter(userData => userData.destination).length;
    const usersWithRoutes = allUsersData.filter(userData => userData.route).length;

    // NEW: Trainer status calculations
    let trainersAssignedToday = 0;
    let trainersReached = 0;
    let trainersOngoing = 0;

    allUsersData.forEach(userData => {
      const { destination, location } = userData;
      
      // Check if trainer has destination for today
      if (destination && destination.date && isToday(destination.date)) {
        trainersAssignedToday++;
        
        // Check if trainer has current location
        if (location) {
          const distance = calculateDistance(
            location.latitude,
            location.longitude,
            destination.latitude,
            destination.longitude
          );
          
          // If within 250m, consider as reached
          if (distance <= 250) {
            trainersReached++;
          } else {
            trainersOngoing++;
          }
        }
      }
    });

    return { 
      totalUsers, 
      totalAvailable,
      activeUsers, 
      usersWithDestinations, 
      usersWithRoutes,
      isLimited: totalAvailable > MAX_VISIBLE_USERS,
      // NEW: Trainer status fields
      trainersAssignedToday,
      trainersReached,
      trainersOngoing
    };
  } else {
    const hasLocation = Boolean(userLocation);
    const hasDestination = Boolean(destination);
    const hasRoute = Boolean(route);
    const speed = userLocation?.speed || 0;

    // NEW: Single user trainer status
    let trainerStatus = 'no_destination';
    let distanceToDestination = null;

    if (destination && destination.date && isToday(destination.date) && userLocation) {
      distanceToDestination = calculateDistance(
        userLocation.latitude,
        userLocation.longitude,
        destination.latitude,
        destination.longitude
      );
      
      trainerStatus = distanceToDestination <= 250 ? 'reached' : 'ongoing';
    } else if (destination && destination.date && isToday(destination.date)) {
      trainerStatus = 'assigned_no_location';
    }

    return { 
      hasLocation, 
      hasDestination, 
      hasRoute, 
      speed,
      trainerStatus,
      distanceToDestination
    };
  }
}, [isTrackingAll, allUsersData, userLocation, destination, route, users?.length]);


//performance warning
const PerformanceWarning = React.memo(() => {
  const userCount = users?.length || 0;
  
  if (userCount <= 100) return null;
  
  return (
    <div className="bg-orange-50 border border-orange-200 rounded-lg p-3 mb-4">
      <div className="flex items-start">
        <svg className="w-5 h-5 text-orange-500 mt-0.5 mr-2" fill="currentColor" viewBox="0 0 20 20">
          <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd"/>
        </svg>
        <div>
          <p className="text-orange-800 font-medium text-sm">High User Count Detected</p>
          <p className="text-orange-700 text-xs mt-1">
            Showing {Math.min(userCount, MAX_VISIBLE_USERS)} of {userCount} users. 
            Zoom in to see more details. Updates every {UPDATE_INTERVALS.MULTI_USER_HUGE/1000}s.
          </p>
        </div>
      </div>
    </div>
  );
});
  // Event handlers
  const handleAssignDestination = async () => {
    if (isTrackingAll) {
      showToast('Cannot assign destinations in multi-user tracking mode', 'warning');
      return;
    }

    try {
      const lat = parseFloat(newDestination.lat);
      const lng = parseFloat(newDestination.lng);
      const date = newDestination.date;
      
      if (isNaN(lat) || isNaN(lng)) {
        showToast('Invalid coordinates. Please select a location first.', 'error');
        return;
      }
      
      await ApiService.assignDestination(
        user._id,
        { latitude: lat, longitude: lng ,date},
    
        token
      );
      
      const dest = await ApiService.getUserDestination(user._id, token);
      setDestination(dest);
      setNewDestination({ lat: '', lng: '' });
      setIsSelectOnMapMode(false);
      
      const input = document.getElementById('autocomplete');
      if (input) input.value = '';
      
      if (tempMarkerRef.current) {
        tempMarkerRef.current.setMap(null);
        tempMarkerRef.current = null;
      }
      
      showToast('Destination assigned successfully!', 'success');
    } catch (e) {
      showToast(e.message || 'Failed to assign destination', 'error');
    }
  };

  const handleDeleteDestination = async () => {
    if (isTrackingAll) {
      showToast('Cannot delete destinations in multi-user tracking mode', 'warning');
      return;
    }

    try {
      await ApiService.deleteDestination(user._id, token);
      setDestination(null);
      setRoute(null);
      
      if (destMarkerRef.current) {
        destMarkerRef.current.setMap(null);
        destMarkerRef.current = null;
      }
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
        polylineRef.current = null;
      }
      
      showToast('Destination deleted successfully!', 'success');
    } catch (e) {
      showToast(e.message || 'Failed to delete destination', 'error');
    }
  };

  const toggleTracking = () => {
    setIsTrackingArmed((prev) => !prev);
    showToast(`Tracking ${!isTrackingArmed ? 'enabled' : 'disabled'}`, 'info');
  };

  const toggleSelectOnMap = () => {
    if (isTrackingAll) {
      showToast('Map selection is only available in single user mode', 'warning');
      return;
    }

    setIsSelectOnMapMode((prev) => !prev);
    if (tempMarkerRef.current) {
      tempMarkerRef.current.setMap(null);
      tempMarkerRef.current = null;
    }
    setNewDestination({ lat: '', lng: '' });
    
    if (!isSelectOnMapMode) {
      showToast('Click on the map to select a destination', 'info');
    }
  };

  const handleMapStyleChange = (newStyle) => {
    setMapStyle(newStyle);
    if (map) {
      map.setMapTypeId(newStyle);
    }
  };

  if (loading && !map) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50 p-4 lg:p-8">
        <LoadingSkeleton />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50">
      {/* Toast Notifications */}
      <ToastNotification 
        message={toast.show ? toast.message : ''} 
        type={toast.type} 
        onClose={hideToast} 
      />

      {/* Header */}
      <div className="bg-white shadow-sm border-b border-gray-200 px-4 lg:px-8 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-4">
            <button
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              className="lg:hidden p-2 rounded-lg bg-gray-100 hover:bg-gray-200 transition-colors"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16"/>
              </svg>
            </button>
            <div>
              <h1 className="text-2xl lg:text-3xl font-bold text-gray-900">
                {isTrackingAll ? `Multi-User Tracking (${users?.length || 0})` : `Tracking ${user?.name || 'User'} `}
              </h1>
              <p className="text-gray-600 text-sm">
                {isTrackingAll ? 'Monitor multiple users in real-time' : 'Track user location and routes'}
              </p>
            </div>
          </div>
          
          <div className="flex items-center space-x-3">
            {/* Map Style Selector */}
            <select
              value={mapStyle}
              onChange={(e) => handleMapStyleChange(e.target.value)}
              className="px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="roadmap">Roadmap</option>
              <option value="satellite">Satellite</option>
              <option value="hybrid">Hybrid</option>
              <option value="terrain">Terrain</option>
            </select>
            
            {/* Tracking Toggle */}
            <button
              onClick={toggleTracking}
              className={`px-4 py-2 rounded-lg font-semibold transition-all duration-200 flex items-center space-x-2 ${
                isTrackingArmed 
                  ? 'bg-amber-500 hover:bg-amber-600 text-white' 
                  : 'bg-emerald-500 hover:bg-emerald-600 text-white'
              }`}
            >
              {isTrackingArmed ? (
                <>
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zM7 8a1 1 0 012 0v4a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v4a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd"/>
                  </svg>
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z" clipRule="evenodd"/>
                  </svg>
                  <span>Start</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row h-[calc(100vh-5rem)]">
        
        {/* Sidebar */}
        <div className={`bg-white shadow-lg border-r border-gray-200 transition-all duration-300 ${
          sidebarCollapsed ? 'w-0 lg:w-16' : 'w-full lg:w-80'
        } overflow-hidden`}>
          <div className="p-4 lg:p-6 h-full overflow-y-auto">
            
              {isTrackingAll && (
                  <div className="mb-6">
                    <h3 className="text-sm font-semibold text-gray-700 mb-2">Filter Users</h3>
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Search users..."
                        value={searchFilter}
                        onChange={(e) => setSearchFilter(e.target.value)}
                        className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <svg className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
                      </svg>
                    </div>
                  </div>
                )}
            {!sidebarCollapsed && (
              <>
                {/* Statistics Cards */}
                <div className="mb-6">
                  <h2 className="text-lg font-semibold text-gray-900 mb-4">
                    {isTrackingAll ? 'Fleet Overview' : 'User Status'}
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
                    {isTrackingAll ? (
                      <>
                        <UserStatCard
                          title="Total Users"
                          value={statistics.totalUsers}
                          color="blue"
                          icon={
                            <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 20 20">
                              <path d="M9 6a3 3 0 11-6 0 3 3 0 016 0zM17 6a3 3 0 11-6 0 3 3 0 016 0zM12.93 17c.046-.327.07-.66.07-1a6.97 6.97 0 00-1.5-4.33A5 5 0 0119 16v1h-6.07zM6 11a5 5 0 015 5v1H1v-1a5 5 0 015-5z"/>
                            </svg>
                          }
                        />
                        <UserStatCard
                            title="Visible Users"
                            value={`${statistics.totalUsers}/${statistics.totalAvailable}`}
                            color="blue"
                            subtitle={statistics.isLimited ? `Limited to ${MAX_VISIBLE_USERS}` : 'All visible'}
                            icon={
                              <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 20 20">
                                <path d="M9 6a3 3 0 11-6 0 3 3 0 016 0zM17 6a3 3 0 11-6 0 3 3 0 016 0z"/>
                              </svg>
                            }
                          />
                            <UserStatCard
                              title="Active Users"
                              value={statistics.activeUsers}
                            color="emerald"
                            subtitle={`${Math.round((statistics.activeUsers / statistics.totalUsers) * 100) || 0}% online`}
                            icon={
                              <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 20 20">
                                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd"/>
                              </svg>
                            }
                            />
                                                        <UserStatCard
                                  title="Assigned Today"
                                  value={statistics.trainersAssignedToday}
                                  color="amber"
                                  subtitle="Trainers with destinations"
                                  icon={
                                    <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 20 20">
                                      <path fillRule="evenodd" d="M6 2a1 1 0 00-1 1v1H4a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-1V3a1 1 0 10-2 0v1H7V3a1 1 0 00-1-1zm0 5a1 1 0 000 2h8a1 1 0 100-2H6z" clipRule="evenodd"/>
                                    </svg>
                                  }
                                />

                                <UserStatCard
                                  title="Reached Destination"
                                  value={statistics.trainersReached}
                                  color="purple"
                                  subtitle="Within 250m of target"
                                  icon={
                                    <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 20 20">
                                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-8.293l-3-3a1 1 0 00-1.414 0l-3 3a1 1 0 001.414 1.414L9 9.414V13a1 1 0 102 0V9.414l1.293 1.293a1 1 0 001.414-1.414z" clipRule="evenodd"/>
                                    </svg>
                                  }
                                />

                                <UserStatCard
                                  title="En Route"
                                  value={statistics.trainersOngoing}
                                  color="blue"
                                  subtitle="Traveling to destination"
                                  icon={
                                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 7l5 5-5 5M6 17l5-5-5-5"/>
                                    </svg>
                                  }
                                />
                                </>
                                 ) : (
                              <>
                      
                        <div className="bg-white border-2 border-dashed border-gray-300 rounded-xl p-4 text-center">
                       <p className="text-2xl font-bold text-gray-900">{statistics.speed.toFixed(2)}</p>             
                        <p className="text-sm text-gray-600">km/h</p>
                        </div>
                        
    
                        
                      </>
                    )}
                  </div>
                </div>

                {/* Search Filter for Multi-User Mode */}
              
{/* Destination Controls for Single User */}
{!isTrackingAll && (
  <div className="mb-6">
    <h3 className="text-sm font-semibold text-gray-700 mb-4">Destination Controls</h3>
    
    <div className="space-y-4">
      <div>
        <label className="block text-xs font-medium text-gray-700 mb-2">Search Places</label>
        <input
          id="autocomplete"
          type="text"
          placeholder="Search for a place..."
          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>
      
      <div>
        <label className="block text-xs font-medium text-gray-700 mb-1">Date (Required)</label>
        <input
          type="date"
          required
          value={newDestination.date || ''}
          onChange={(e) => setNewDestination({ ...newDestination, date: e.target.value })}
          className="w-full px-2 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>
      
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Latitude</label>
          <input
            type="number"
            step="any"
            placeholder="Lat"
            value={newDestination.lat}
            onChange={(e) => setNewDestination({ ...newDestination, lat: e.target.value })}
            className="w-full px-2 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Longitude</label>
          <input
            type="number"
            step="any"
            placeholder="Lng"
            value={newDestination.lng}
            onChange={(e) => setNewDestination({ ...newDestination, lng: e.target.value })}
            className="w-full px-2 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>
      
      <div className="grid grid-cols-1 gap-2">
        <button
          onClick={toggleSelectOnMap}
          className={`w-full py-2 px-3 rounded-lg text-sm font-medium transition-all duration-200 ${
            isSelectOnMapMode 
              ? 'bg-orange-500 hover:bg-orange-600 text-white' 
              : 'bg-purple-500 hover:bg-purple-600 text-white'
          }`}
        >
          {isSelectOnMapMode ? 'Cancel Selection' : 'Select on Map'}
        </button>
        
        <button
          onClick={() => handleAssignDestination({ ...newDestination })}
          disabled={!newDestination.lat || !newDestination.lng || !newDestination.date}
          className="w-full bg-blue-500 hover:bg-blue-600 text-white py-2 px-3 rounded-lg text-sm font-medium disabled:bg-gray-300 disabled:cursor-not-allowed transition-all duration-200"
        >
          Assign Destination
        </button>
        
        <button
          onClick={handleDeleteDestination}
          className="w-full bg-red-500 hover:bg-red-600 text-white py-2 px-3 rounded-lg text-sm font-medium transition-all duration-200"
        >
          Clear Destination
        </button>
      </div>
      
      {isSelectOnMapMode && (
        <div className="bg-blue-50 text-blue-800 p-3 rounded-lg text-xs">
          💡 Click anywhere on the map to select your destination
        </div>
      )}
    </div>
  </div>
)}
                {/* Status Information */}
                <div className="mb-6">
                  <h3 className="text-sm font-semibold text-gray-700 mb-4">
                    {isTrackingAll ? 'Fleet Status' : 'Current Status'}
                  </h3>
                  
                  {isTrackingAll ? (
                    <div className="space-y-3">
                      <div className="bg-blue-50 p-4 rounded-lg border border-blue-200">
                        <div className="flex items-center mb-2">
                          <svg className="w-5 h-5 text-blue-600 mr-2" fill="currentColor" viewBox="0 0 20 20">
                            <path d="M9 6a3 3 0 11-6 0 3 3 0 016 0zM17 6a3 3 0 11-6 0 3 3 0 016 0zM12.93 17c.046-.327.07-.66.07-1a6.97 6.97 0 00-1.5-4.33A5 5 0 0119 16v1h-6.07zM6 11a5 5 0 015 5v1H1v-1a5 5 0 015-5z"/>
                          </svg>
                          <span className="font-medium text-blue-800">Multi-User Tracking</span>
                        </div>
                        <div className="text-sm text-blue-600 space-y-1">
                          <p>📍 Active: {statistics.activeUsers}/{statistics.totalUsers}</p>
                          <p>🎯 With Destinations: {statistics.usersWithDestinations}</p>
                          <p>🛣️ Active Routes: {statistics.usersWithRoutes}</p>
                        </div>
                      </div>
                      
                      <div className="bg-amber-50 p-4 rounded-lg border border-amber-200">
                        <p className="text-amber-800 text-sm">
                          💡 Click on user markers to see detailed information including location, speed, distance, and ETA.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {userLocation ? (
                        <div className="bg-blue-50 p-4 rounded-lg border border-blue-200">
                          <div className="flex items-center mb-2">
                            <svg className="w-5 h-5 text-blue-600 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/>
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/>
                            </svg>
                            <span className="font-medium text-blue-800">Current Location</span>
                          </div>
                          <div className="text-sm text-blue-600 space-y-1">
                            <p>{userLocation.latitude.toFixed(6)}, {userLocation.longitude.toFixed(6)}</p>
                            <p>🚗 Speed: {userLocation.speed.toFixed(2) || 0} km/h</p>
                          </div>
                        </div>
                      ) : (
                        <div className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                          <p className="text-gray-500 text-sm">📍 No location data available</p>
                        </div>
                      )}
                      
                      {destination ? (
                        <div className="bg-red-50 p-4 rounded-lg border border-red-200">
                          <div className="flex items-center mb-2">
                            <svg className="w-5 h-5 text-red-600 mr-2" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd"/>
                            </svg>
                            <span className="font-medium text-red-800">Destination</span>
                          </div>
                          <p className="text-sm text-red-600">
                            {destination.latitude.toFixed(6)}, {destination.longitude.toFixed(6)}
                          </p>
                        </div>
                      ) : (
                        <div className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                          <p className="text-gray-500 text-sm">🎯 No destination set</p>
                        </div>
                      )}
                      
                      {route ? (
                        <div className="bg-green-50 p-4 rounded-lg border border-green-200">
                          <div className="flex items-center mb-2">
                            <svg className="w-5 h-5 text-green-600 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7"/>
                            </svg>
                            <span className="font-medium text-green-800">Route Information</span>
                          </div>
                          <div className="text-sm text-green-600 space-y-1">
                            <p>📏 Distance: {route.distanceText || (route.distance ? route.distance.toFixed(2) + ' km' : 'N/A')}</p>
                            <p>⏱️ ETA: {route.duration || 'N/A'}</p>
                            {route.isStraightLine && (
                              <p className="text-xs text-orange-600 mt-2">
                                ⚠️ Straight-line estimate (routing service unavailable)
                              </p>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                          <p className="text-gray-500 text-sm">🛣️ No route data available</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {error && (
                  <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-4">
                    <div className="flex">
                      <div className="flex-shrink-0">
                        <svg className="h-5 w-5 text-red-400" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd"/>
                        </svg>
                      </div>
                      <div className="ml-3">
                        <p className="text-red-800 font-medium text-sm">{error}</p>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
            
            {sidebarCollapsed && (
              <div className="hidden lg:flex flex-col items-center space-y-4 py-4">
                <button
                  onClick={() => setSidebarCollapsed(false)}
                  className="p-2 rounded-lg bg-gray-100 hover:bg-gray-200 transition-colors"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"/>
                  </svg>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Map Container */}
        <div className="flex-1 relative">
          <div 
            ref={mapRef} 
            className="w-full h-full"
          />
          
          {/* Map Controls Overlay */}
          <div className="absolute top-4 left-4 bg-white rounded-lg shadow-lg p-2 space-y-2">
            <button
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              className="w-10 h-10 bg-white hover:bg-gray-50 rounded-lg shadow-md flex items-center justify-center transition-colors"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16"/>
              </svg>
            </button>
          </div>
          
          {/* Map Instructions */}
          {isSelectOnMapMode && !isTrackingAll && (
            <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2 bg-blue-600 text-white px-6 py-3 rounded-lg shadow-lg">
              <p className="text-sm font-medium">Click on the map to select destination location</p>
            </div>
          )}
          
          {/* Loading Indicator */}
          {loading && (
            <div className="absolute top-4 right-4 bg-white rounded-lg shadow-lg p-3 flex items-center space-x-2">
              <svg className="animate-spin h-4 w-4 text-blue-600" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"/>
              </svg>
              <span className="text-sm text-gray-600">Updating...</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default MapView;
