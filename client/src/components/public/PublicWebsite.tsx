'use client';

import React, { useState, Suspense, lazy } from 'react';
import { DatabaseSchema } from '@/types';
import Navbar from './Navbar';
import HandshakeHero from './HandshakeHero';
import LogoMarquee from './LogoMarquee';
import Portfolio from './Portfolio';

// Lazy-load below-the-fold sections for ultra-fast initial mobile & desktop paint
const ServicesSection = lazy(() => import('./ServicesSection'));
const AboutSection = lazy(() => import('./AboutSection'));
const ProcessSection = lazy(() => import('./ProcessSection'));
const TestimonialsSection = lazy(() => import('./TestimonialsSection'));
const ContactSection = lazy(() => import('./ContactSection'));
const Footer = lazy(() => import('./Footer'));

interface PublicWebsiteProps {
  initialData: DatabaseSchema;
}

export default function PublicWebsite({ initialData }: PublicWebsiteProps) {
  const [selectedServiceForInquiry, setSelectedServiceForInquiry] = useState<string>('');

  const publishedProjects = (initialData.projects || []).filter((p) => p.published);
  const publishedServices = (initialData.services || []).filter((s) => s.published);
  const publishedTestimonials = (initialData.testimonials || []).filter((t) => t.published);

  return (
    <main className="min-h-screen bg-transparent text-[#F5F5F5] flex flex-col selection:bg-[#DC2626] selection:text-white overflow-x-clip">
      {/* 1. Minimal Transparent Navigation */}
      <Navbar settings={initialData.settings} />

      {/* 2. Full-screen Scroll-Controlled 3D Handshake Hero */}
      <HandshakeHero content={initialData.content.hero} />

      {/* 2.5 Infinite Auto-Sliding Brand Logos */}
      <LogoMarquee
        logos={initialData.content?.partnerLogos}
        title={initialData.content?.marqueeTitle}
      />

      {/* 3. Selected Works Portfolio */}
      <Portfolio projects={publishedProjects} />

      {/* 4–9. Below-the-fold sections loaded progressively */}
      <Suspense fallback={null}>
        <div className="cv-auto">
          <ServicesSection
            services={publishedServices}
            onSelectService={(serviceTitle) => setSelectedServiceForInquiry(serviceTitle)}
          />
        </div>
        <div className="cv-auto">
          <AboutSection content={initialData.content.about} />
        </div>
        <div className="cv-auto">
          <ProcessSection content={initialData.content.process} />
        </div>
        <div className="cv-auto">
          <TestimonialsSection testimonials={publishedTestimonials} />
        </div>
        <div className="cv-auto">
          <ContactSection
            content={initialData.content.finalCta}
            settings={initialData.settings}
            services={publishedServices}
            preSelectedService={selectedServiceForInquiry}
          />
        </div>
        <Footer settings={initialData.settings} />
      </Suspense>
    </main>
  );
}
