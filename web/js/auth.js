export function getToken() {
  return localStorage.getItem("voice-recorder-token");
}

export function requireAuth() {
  if (getToken()) {
    return true;
  }

  window.location.replace("/login.html");
  return false;
}

export function logout() {
  localStorage.removeItem("voice-recorder-token");
  localStorage.removeItem("voice-recorder-user");
  window.location.replace("/login.html");
}

export function bindLogout() {
  const link = document.getElementById("logoutLink");

  if (link) {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      logout();
    });
  }
}