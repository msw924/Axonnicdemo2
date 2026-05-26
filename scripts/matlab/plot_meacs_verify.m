% Quick parity plot of ch1 volts exported by scripts/verify_meacs_stream.ts
% Run from repo root: matlab -batch "cd('$(pwd)'); run('scripts/matlab/plot_meacs_verify.m')"
% Or open this file in MATLAB and press Run.
%
% Tune these to mirror monitor display settings:
monitorWindowSec = 120;  % UI "Window (seconds)"
monitorBinMs = 10;       % UI "Bin width (ms)"
monitorSmoothBins = 0;   % UI "Extra smooth (bins)"

root = fileparts(fileparts(fileparts(mfilename('fullpath'))));
csvPath = fullfile(root, 'scripts', '_scratch', 'meacs_verify_ch1.csv');
if ~isfile(csvPath)
    error('Missing %s — run: cd app-ts && npx tsx ../scripts/verify_meacs_stream.ts "../docs/wireshark capture.pcapng"', csvPath);
end
v = readmatrix(csvPath);
t = (0:length(v)-1)' / 2048; % SAMPLE_RATE_HZ in meacs-decode.ts
windowSamples = max(1, round(monitorWindowSec * 2048));
if length(v) > windowSamples
    vWindow = v(end-windowSamples+1:end);
else
    vWindow = v;
end

samplesPerBin = max(1, round((monitorBinMs / 1000) * 2048));
binCount = ceil(length(vWindow) / samplesPerBin);
vBinned = zeros(binCount, 1);
for i = 1:binCount
    s = (i-1)*samplesPerBin + 1;
    e = min(length(vWindow), s + samplesPerBin - 1);
    vBinned(i) = mean(vWindow(s:e)); % monitor raw mode = signed mean per bin
end
if monitorSmoothBins > 1
    k = ones(monitorSmoothBins, 1) / monitorSmoothBins;
    vBinned = conv(vBinned, k, 'same');
end
tBinned = (0:length(vBinned)-1)' * (samplesPerBin / 2048);

figure('Name', 'MEACS ch1 verify', 'NumberTitle', 'off');
plot(tBinned, vBinned * 1e6, 'Color', [0.1 0.35 0.65]);
xlabel('Time (s)');
ylabel('Amplitude (\muV)');
title('TCP decode verify — channel 1 (monitor-style binned view)');
grid on;
fprintf('Plotted %d bins (window %.1fs, bin %.1fms, smooth %d), duration %.3f s\n', ...
    length(vBinned), monitorWindowSec, monitorBinMs, monitorSmoothBins, tBinned(end));
