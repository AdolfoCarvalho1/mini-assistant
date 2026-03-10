import os
import sys
import json
import queue
import sounddevice as sd
from vosk import Model, KaldiRecognizer
import pyttsx3
import requests
import numpy as np

# Configurações
MODEL_PATH = "model"  # Pasta onde o modelo do Vosk será baixado
SERVER_URL = "http://127.0.0.1:8000/api/chat"
SAMPLE_RATE = 16000

# Inicializar TTS (Voz nativa do Windows - SAPI5)
engine = pyttsx3.init()
engine.setProperty('rate', 180)    # Velocidade da fala
engine.setProperty('volume', 1.0) # Volume máximo

def speak(text):
    """Fala o texto usando o motor nativo do Windows."""
    print(f"Jarvis: {text}")
    engine.say(text)
    engine.runAndWait()

def check_model():
    """Verifica se o modelo do Vosk existe."""
    if not os.path.exists(MODEL_PATH):
        print("-" * 50)
        print("ERRO: Modelo do Vosk não encontrado!")
        print(f"Por favor, baixe o modelo 'vosk-model-small-pt-0.3' em:")
        print("https://alphacephei.com/vosk/models")
        print(f"Extraia o conteúdo para a pasta: {os.path.abspath(MODEL_PATH)}")
        print("-" * 50)
        speak("Senhor, eu preciso que você baixe o meu modelo de linguagem para que eu possa te ouvir.")
        sys.exit(1)

def listen(model):
    """Escuta o microfone e retorna o texto reconhecido."""
    q = queue.Queue()

    def callback(indata, frames, time, status):
        if status:
            print(status, file=sys.stderr)
        q.put(bytes(indata))

    with sd.RawInputStream(samplerate=SAMPLE_RATE, blocksize=8000, dtype='int16',
                           channels=1, callback=callback):
        rec = KaldiRecognizer(model, SAMPLE_RATE)
        print(">>> Jarvis está ouvindo... (Pressione Ctrl+C para sair)")
        
        while True:
            data = q.get()
            if rec.AcceptWaveform(data):
                result = json.loads(rec.Result())
                text = result.get("text", "")
                if text:
                    return text

def send_to_jarvis(text):
    """Envia o texto para a API do mini-assistant."""
    payload = {
        "messages": [{"role": "user", "content": text}],
        "stream": False # Para áudio, resposta completa é melhor
    }
    try:
        response = requests.post(SERVER_URL, json=payload)
        if response.status_code == 200:
            return response.json().get("message", {}).get("content", "Não entendi a resposta.")
        return "Erro na comunicação com o servidor."
    except Exception as e:
        return f"Erro de conexão: {str(e)}"

def main():
    check_model()
    model = Model(MODEL_PATH)
    
    speak("Sistema iniciado. Como posso ajudar, senhor?")
    
    try:
        while True:
            user_text = listen(model)
            print(f"Você: {user_text}")
            
            if "sair" in user_text or "desligar" in user_text:
                speak("Desligando sistemas. Até logo, senhor.")
                break
                
            response_text = send_to_jarvis(user_text)
            speak(response_text)
            
    except KeyboardInterrupt:
        print("\nEncerrando...")
    except Exception as e:
        print(f"Ocorreu um erro: {e}")
        speak("Ocorreu um erro inesperado no meu núcleo de áudio.")

if __name__ == "__main__":
    main()
