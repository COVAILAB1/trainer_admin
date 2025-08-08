const ApiService = {
  baseUrl: 'https://trainer-backend-soj9.onrender.com',
  googleMapsApiKey: 'AIzaSyDSdQdpZQxS1cI_6nbz32U9zgpdj8oddes',

  async getUsers(token) {
    const response = await fetch(`${this.baseUrl}/users`, {
      headers: { 'Authorization': `Bearer ${token}` },
    });
    if (response.ok) return await response.json();
    throw new Error(`Failed to load users: ${response.status}`);
  },

  async addUser(userData, token) {
    const response = await fetch(`${this.baseUrl}/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify(userData),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(`Failed to add user: ${body.message || response.status}`);
    }
  },

  async updateUser(userId, userData, token) {
    console.log('Updating user:', userId, userData);
    const response = await fetch(`${this.baseUrl}/users/${userId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify(userData),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(`Failed to update user: ${body.message || response.status}`);
    }
  },

  async deleteUser(userId, token) {
    console.log('Deleting user:', userId);
    const response = await fetch(`${this.baseUrl}/users/${userId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`Failed to delete user: ${response.status}`);
  },

  async assignDestination(userId, destinationData, token) {
    console.log('Assigning destination:', userId, destinationData);
    const response = await fetch(`${this.baseUrl}/destination`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({
        userId,
        ...destinationData,
        date: new Date().toISOString().split('T')[0],
      }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(`Failed to assign destination: ${body.message || response.status}`);
    }
  },

  async deleteDestination(userId, token) {
    console.log('Deleting destination:', userId);
    const response = await fetch(`${this.baseUrl}/destination/${userId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` },
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(`Failed to delete destination: ${body.message || response.status}`);
    }
  },

  async getUserDestination(userId, token) {
    const response = await fetch(`${this.baseUrl}/destination/${userId}`, {
      headers: { 'Authorization': `Bearer ${token}` },
    });
    if (response.ok) return await response.json();
    throw new Error(`Failed to load destination: ${response.status}`);
  },

  async getUserTrackingData(userId, token) {
    const response = await fetch(`${this.baseUrl}/tracking/${userId}`, {
      headers: { 'Authorization': `Bearer ${token}` },
    });
    console.log('Tracking response status:', response.status);
    if (response.ok) return await response.json();
    throw new Error(`Failed to load tracking data: ${response.status}`);
  },
    async getUserStatuses(token) {
    const response = await fetch(`${this.baseUrl}/users/status`, {
      headers: { 'Authorization': `Bearer ${token}` },
    });
    if (response.ok) return await response.json();
    throw new Error(`Failed to load user statuses: ${response.status}`);
  },

  // Method 1: Using Google Maps Directions Service (Recommended)
  async getRoute(origin, destination) {
    return new Promise((resolve, reject) => {
      if (!origin || !destination || isNaN(origin.lat) || isNaN(origin.lng) || isNaN(destination.lat) || isNaN(destination.lng)) {
        console.log('Invalid route coordinates:', { origin, destination });
        reject(new Error('Invalid or missing coordinates'));
        return;
      }

      // Check if Google Maps is loaded
      if (!window.google || !window.google.maps) {
        console.error('Google Maps not loaded');
        reject(new Error('Google Maps not loaded'));
        return;
      }

      const directionsService = new window.google.maps.DirectionsService();
      
      const request = {
        origin: new window.google.maps.LatLng(origin.lat, origin.lng),
        destination: new window.google.maps.LatLng(destination.lat, destination.lng),
        travelMode: window.google.maps.TravelMode.DRIVING,
        unitSystem: window.google.maps.UnitSystem.METRIC,
        avoidHighways: false,
        avoidTolls: false
      };

      console.log('Requesting route with Directions Service:', request);

      directionsService.route(request, (response, status) => {
        console.log('Directions Service response:', { status, response });
        
        if (status === 'OK' && response.routes && response.routes.length > 0) {
          const route = response.routes[0];
          const leg = route.legs[0];
          
          // Extract route points from the path
          const points = [];
          route.overview_path.forEach(point => {
            points.push({
              lat: point.lat(),
              lng: point.lng()
            });
          });
          
          const routeData = {
            points: points,
            duration: leg.duration.text,
            distance: leg.distance.value / 1000.0, // Convert to km
            distanceText: leg.distance.text,
            durationValue: leg.duration.value // seconds
          };
          
          console.log('Processed route data:', routeData);
          resolve(routeData);
        } else {
          console.error('Directions service failed:', status);
          reject(new Error(`Directions service failed: ${status}`));
        }
      });
    });
  },

  // Method 2: Alternative using fetch with CORS proxy (Fallback)
  async getRouteFallback(origin, destination) {
    if (!origin || !destination || isNaN(origin.lat) || isNaN(origin.lng) || isNaN(destination.lat) || isNaN(destination.lng)) {
      console.log('Invalid route coordinates:', { origin, destination });
      throw new Error('Invalid or missing coordinates');
    }

    // Use a CORS proxy or your backend endpoint
    const proxyUrl = 'https://cors-anywhere.herokuapp.com/';
    const url = `${proxyUrl}https://maps.googleapis.com/maps/api/directions/json?origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&key=${this.googleMapsApiKey}`;
    
    console.log('Fetching route with fallback method:', url);
    
    try {
      const response = await fetch(url);
      const data = await response.json();
      console.log('Route API response:', data);
      
      if (data.status === 'OK') {
        const route = data.routes[0];
        const leg = route.legs[0];
        const polyline = route.overview_polyline.points;
        const points = this.decodePolyline(polyline);
        
        console.log('Decoded route points:', points);
        
        if (!points || points.length === 0) {
          throw new Error('No valid route points found');
        }
        
        return {
          points,
          duration: leg.duration.text,
          distance: leg.distance.value / 1000.0,
          distanceText: leg.distance.text,
          durationValue: leg.duration.value
        };
      }
      throw new Error(`Directions API error: ${data.status}`);
    } catch (e) {
      console.log('Route fetch failed:', e.message);
      throw e;
    }
  },

  // Method 3: Create route via your backend (Most Recommended)
  async getRouteViaBackend(origin, destination, token) {
    if (!origin || !destination || isNaN(origin.lat) || isNaN(origin.lng) || isNaN(destination.lat) || isNaN(destination.lng)) {
      console.log('Invalid route coordinates:', { origin, destination });
      throw new Error('Invalid or missing coordinates');
    }

    console.log('Fetching route via backend:', { origin, destination });
    
    try {
      const response = await fetch(`${this.baseUrl}/route`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          origin: { latitude: origin.lat, longitude: origin.lng },
          destination: { latitude: destination.lat, longitude: destination.lng }
        }),
      });
      
      if (response.ok) {
        const routeData = await response.json();
        console.log('Backend route response:', routeData);
        return routeData;
      } else {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(`Backend route failed: ${errorData.message || response.status}`);
      }
    } catch (e) {
      console.log('Backend route fetch failed:', e.message);
      // Fallback to client-side method
      return this.getRoute(origin, destination);
    }
  },

  // Calculate simple straight-line distance (Fallback for route calculation)
  calculateStraightLineRoute(origin, destination) {
    console.log('Calculating straight-line route:', { origin, destination });
    
    // Calculate distance using Haversine formula
    const R = 6371; // Earth's radius in km
    const dLat = this.toRad(destination.lat - origin.lat);
    const dLon = this.toRad(destination.lng - origin.lng);
    const lat1 = this.toRad(origin.lat);
    const lat2 = this.toRad(destination.lat);

    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.sin(dLon/2) * Math.sin(dLon/2) * Math.cos(lat1) * Math.cos(lat2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    const distance = R * c;

    // Create a simple straight line between points
    const points = [
      { lat: origin.lat, lng: origin.lng },
      { lat: destination.lat, lng: destination.lng }
    ];

    // Estimate duration (assuming average speed of 50 km/h)
    const estimatedDuration = Math.round((distance / 50) * 60); // minutes
    const durationText = estimatedDuration < 60 
      ? `${estimatedDuration} mins` 
      : `${Math.floor(estimatedDuration / 60)} hours ${estimatedDuration % 60} mins`;

    return {
      points,
      distance: parseFloat(distance.toFixed(2)),
      duration: durationText,
      distanceText: `${distance.toFixed(1)} km`,
      durationValue: estimatedDuration * 60, // seconds
      isStraightLine: true
    };
  },

  toRad(degrees) {
    return degrees * (Math.PI / 180);
  },

  decodePolyline(encoded) {
    if (!encoded) return [];
    
    let points = [];
    let index = 0, len = encoded.length;
    let lat = 0, lng = 0;
    
    try {
      while (index < len) {
        let b, shift = 0, result = 0;
        do {
          b = encoded.charCodeAt(index++) - 63;
          result |= (b & 0x1f) << shift;
          shift += 5;
        } while (b >= 0x20);
        let dlat = (result & 1) ? ~(result >> 1) : (result >> 1);
        lat += dlat;
        
        shift = 0;
        result = 0;
        do {
          b = encoded.charCodeAt(index++) - 63;
          result |= (b & 0x1f) << shift;
          shift += 5;
        } while (b >= 0x20);
        let dlng = (result & 1) ? ~(result >> 1) : (result >> 1);
        lng += dlng;
        
        points.push({ lat: lat / 1E5, lng: lng / 1E5 });
      }
    } catch (e) {
      console.error('Polyline decoding error:', e);
      return [];
    }
    
    return points;
  },

  // Enhanced route method with fallbacks
  async getRouteWithFallback(origin, destination, token) {
    console.log('Getting route with fallback strategy:', { origin, destination });
    
    try {
      // Method 1: Try backend first (if you have a backend route endpoint)
      if (token) {
        try {
          return await this.getRouteViaBackend(origin, destination, token);
        } catch (e) {
          console.log('Backend route failed, trying client-side:', e.message);
        }
      }
      
      // Method 2: Try Google Directions Service
      try {
        return await this.getRoute(origin, destination);
      } catch (e) {
        console.log('Directions Service failed, trying straight-line:', e.message);
      }
      
      // Method 3: Fallback to straight-line calculation
      return this.calculateStraightLineRoute(origin, destination);
      
    } catch (e) {
      console.error('All route methods failed:', e.message);
      throw new Error('Unable to calculate route');
    }
  }
};

export default ApiService;