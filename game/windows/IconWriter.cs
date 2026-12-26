using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;

// Read the existing PNG and wrap scaled, uncropped variants in a Windows ICO.
// The source image is never opened for writing.
internal static class IconWriter
{
    private static byte[] Render(Image input, int width)
    {
        using (var png = new MemoryStream())
        using (var bitmap = new Bitmap(width, width, PixelFormat.Format32bppArgb))
        using (var canvas = Graphics.FromImage(bitmap))
        {
            float scale = (float)width / Math.Max(input.Width, input.Height);
            int w = Math.Max(1, (int)Math.Round(input.Width * scale));
            int h = Math.Max(1, (int)Math.Round(input.Height * scale));
            canvas.Clear(Color.Transparent);
            canvas.CompositingMode = CompositingMode.SourceCopy;
            canvas.InterpolationMode = InterpolationMode.HighQualityBicubic;
            canvas.PixelOffsetMode = PixelOffsetMode.HighQuality;
            using (var attributes = new ImageAttributes())
            {
                attributes.SetWrapMode(WrapMode.TileFlipXY);
                var dest = new Rectangle((width - w) / 2, (width - h) / 2, w, h);
                canvas.DrawImage(input, dest, 0, 0, input.Width, input.Height, GraphicsUnit.Pixel, attributes);
            }
            bitmap.Save(png, ImageFormat.Png);
            return png.ToArray();
        }
    }

    private static void Main(string[] args)
    {
        int[] sizes = { 16, 20, 24, 32, 40, 48, 64, 96, 128, 256 };
        byte[][] images;
        using (var source = Image.FromFile(args[0]))
            images = Array.ConvertAll(sizes, size => Render(source, size));
        using (var file = new BinaryWriter(File.Create(args[1])))
        {
            file.Write((short)0);
            file.Write((short)1);
            file.Write((short)sizes.Length);
            int offset = 6 + 16 * sizes.Length;
            for (int i = 0; i < sizes.Length; i++)
            {
                file.Write((byte)sizes[i]);
                file.Write((byte)sizes[i]);
                file.Write((short)0);
                file.Write((short)1);
                file.Write((short)32);
                file.Write(images[i].Length);
                file.Write(offset);
                offset += images[i].Length;
            }
            foreach (var image in images) file.Write(image);
        }
    }
}
