const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");
const showRegister = document.getElementById("showRegister");
const showLogin = document.getElementById("showLogin");

const loginUsername = document.getElementById("loginUsername");
const loginPassword = document.getElementById("loginPassword");
const loginButton = document.getElementById("loginButton");
const loginError = document.getElementById("loginError");

const registerUsername = document.getElementById("registerUsername");
const registerPassword = document.getElementById("registerPassword");
const registerPasswordConfirm = document.getElementById("registerPasswordConfirm");
const registerButton = document.getElementById("registerButton");
const registerError = document.getElementById("registerError");

if (localStorage.getItem("voice-recorder-token")) {
  window.location.href = "/";
}

showRegister.addEventListener("click", (e) => {
  e.preventDefault();
  loginForm.hidden = true;
  registerForm.hidden = false;
  registerUsername.focus();
});

showLogin.addEventListener("click", (e) => {
  e.preventDefault();
  registerForm.hidden = true;
  loginForm.hidden = false;
  loginUsername.focus();
});

loginButton.addEventListener("click", async () => {
  loginError.textContent = "";
  
  const username = loginUsername.value.trim();
  const password = loginPassword.value;
  
  if (!username || !password) {
    loginError.textContent = "Заполните все поля";
    return;
  }
  
  loginButton.disabled = true;
  loginButton.textContent = "Вход...";
  
  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ username, password })
    });
    
    const data = await response.json();
    
    if (!response.ok) {
      throw new Error(data.error || "Ошибка входа");
    }
    
    localStorage.setItem("voice-recorder-token", data.token);
    localStorage.setItem("voice-recorder-user", JSON.stringify({
      id: data.user_id,
      username: data.username
    }));
    
    window.location.href = "/";
  } catch (error) {
    loginError.textContent = error.message;
  } finally {
    loginButton.disabled = false;
    loginButton.textContent = "Войти";
  }
});

registerButton.addEventListener("click", async () => {
  registerError.textContent = "";
  
  const username = registerUsername.value.trim();
  const password = registerPassword.value;
  const passwordConfirm = registerPasswordConfirm.value;
  
  if (!username || !password || !passwordConfirm) {
    registerError.textContent = "Заполните все поля";
    return;
  }
  
  if (username.length < 3 || username.length > 100) {
    registerError.textContent = "Имя пользователя: 3-100 символов";
    return;
  }
  
  if (password.length < 6) {
    registerError.textContent = "Пароль: минимум 6 символов";
    return;
  }
  
  if (password !== passwordConfirm) {
    registerError.textContent = "Пароли не совпадают";
    return;
  }
  
  registerButton.disabled = true;
  registerButton.textContent = "Регистрация...";
  
  try {
    const response = await fetch("/api/auth/register", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ username, password })
    });
    
    const data = await response.json();
    
    if (!response.ok) {
      throw new Error(data.error || "Ошибка регистрации");
    }
    
    localStorage.setItem("voice-recorder-token", data.token);
    localStorage.setItem("voice-recorder-user", JSON.stringify({
      id: data.user_id,
      username: data.username
    }));
    
    window.location.href = "/";
  } catch (error) {
    registerError.textContent = error.message;
  } finally {
    registerButton.disabled = false;
    registerButton.textContent = "Зарегистрироваться";
  }
});