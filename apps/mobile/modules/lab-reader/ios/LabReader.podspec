Pod::Spec.new do |s|
  s.name           = 'LabReader'
  s.version        = '1.0.0'
  s.summary        = 'Reads lab reports on the phone'
  s.description    = 'Reads the text of a lab report from a PDF or a photo with PDFKit and Vision.'
  s.license        = 'GPL-3.0-only'
  s.author         = 'OpenHoop'
  s.homepage       = 'https://github.com/DarioDML/OpenHoop'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/DarioDML/OpenHoop.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'PDFKit', 'Vision', 'ImageIO'
  s.source_files   = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
