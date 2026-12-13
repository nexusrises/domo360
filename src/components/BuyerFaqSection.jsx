import React, { useState } from 'react';
import { HelpCircle, ChevronDown } from 'lucide-react';
import { buyerFaqs } from '../data/buyerFaqs';

export default function BuyerFaqSection() {
  const [openFaq, setOpenFaq] = useState(0);

  const toggleFaq = (idx) => {
    setOpenFaq((prev) => (prev === idx ? null : idx));
  };

  return (
    <section className="w-full max-w-5xl mx-auto px-3.5 sm:px-6 py-12 relative z-10 border-t border-slate-200/80">
      <div className="max-w-3xl mx-auto text-center mb-10">
        <HelpCircle className="w-8 h-8 text-[#ea580c] mx-auto mb-3" />
        <span className="text-[#008b99] text-xs font-black tracking-widest uppercase block mb-2 font-display">
          GUÍA DE COMPRA SEGURA EN JULIACA
        </span>
        <h2 className="text-2xl sm:text-4xl font-black text-slate-900 leading-tight font-display">
          Preguntas Frecuentes sobre Terrenos y Casas en Venta en Juliaca
        </h2>
        <p className="text-slate-600 text-xs sm:text-sm mt-3 leading-relaxed font-medium">
          Resolvemos las dudas más comunes sobre precios, zonas con mayor crecimiento, verificación en SUNARP o Escritura Pública y recorridos virtuales 360°.
        </p>
      </div>

      <div className="max-w-3xl mx-auto space-y-3.5 text-left">
        {buyerFaqs.map((faq, idx) => (
          <div
            key={idx}
            className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-sm transition-all duration-300"
          >
            <h3>
              <button
                type="button"
                onClick={() => toggleFaq(idx)}
                className="w-full flex items-center justify-between p-5 text-slate-900 text-xs sm:text-sm font-bold text-left hover:bg-slate-50 transition cursor-pointer select-none font-display focus:outline-none"
              >
                <span className="pr-4">{faq.question}</span>
                <ChevronDown
                  className={`w-5 h-5 text-[#ea580c] shrink-0 transition-transform duration-300 ${
                    openFaq === idx ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </h3>

            <div
              className={`transition-all duration-300 ease-in-out overflow-hidden ${
                openFaq === idx
                  ? 'max-h-[420px] border-t border-slate-100 opacity-100'
                  : 'max-h-0 opacity-0'
              }`}
            >
              <p className="p-5 text-slate-600 text-xs sm:text-sm leading-relaxed font-medium">
                {faq.answer}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
