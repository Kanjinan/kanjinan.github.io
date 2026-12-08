// Reechantillonnage par FFT identique a gnglib.resample (numpy 2.5.4) :
//   spec = np.fft.rfft(x) ; out = np.fft.irfft(spec[:keep] ou complete de zeros, n) * (n / len(x))
// Memes appels a pocketfft (commit 33ae5dc, celui de numpy 2.5.4) que numpy/fft/_pocketfft_umath.cpp
// (boucles non vectorisees : un seul signal a la fois).
#define POCKETFFT_NO_MULTITHREADING
#include "pocketfft_hdronly.h"
#include <complex>
#include <vector>
#include <emscripten/emscripten.h>

using cplx = std::complex<double>;

extern "C" EMSCRIPTEN_KEEPALIVE
void resample(const double *x, size_t len, size_t n, double *out)
{
    // rfft (rfft_impl, npts = len, fct = 1)
    const size_t nspec = len / 2 + 1;
    std::vector<cplx> spec(nspec);
    {
        double *b = &reinterpret_cast<double *>(spec.data())[1];
        const size_t nb = nspec * 2 - 1;
        size_t i = 0;
        for (; i < len && i < nb; i++) b[i] = x[i];
        for (; i < nb; i++) b[i] = 0;
        pocketfft::detail::pocketfft_r<double> plan(len);
        plan.exec(b, 1.0, pocketfft::FORWARD);
        spec[0] = spec[0].imag();
    }
    // entree d'irfft : spec[:keep] ou spec complete de zeros
    const size_t keep = n / 2 + 1;
    std::vector<cplx> in(keep);
    for (size_t i = 0; i < keep; i++) in[i] = i < nspec ? spec[i] : cplx(0, 0);
    const size_t nin = keep;
    // irfft (irfft_loop, nout = n, fct = 1/n)
    out[0] = in[0].real();
    if (n > 1) {
        cplx *cb = reinterpret_cast<cplx *>(&out[1]);
        const size_t nc = (n - 1) / 2;
        size_t i = 0;
        for (; i < nin - 1 && i < nc; i++) cb[i] = in[1 + i];
        for (; i < nc; i++) cb[i] = 0;
        if (n % 2 == 0) out[n - 1] = (n / 2 >= nin) ? 0.0 : in[n / 2].real();
    }
    pocketfft::detail::pocketfft_r<double> plan(n);
    plan.exec(out, 1.0 / double(n), pocketfft::BACKWARD);
    const double scale = double(n) / double(len);
    for (size_t i = 0; i < n; i++) out[i] = out[i] * scale;
}
